package unpack

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"encoding/binary"
	"fmt"
	"hash/crc32"
	"io"
	"math/rand/v2"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// film returns bytes that can't be made smaller.
func film(size int) []byte {
	data := make([]byte, size)
	source := rand.NewChaCha8([32]byte{byte(size), byte(size >> 8)})
	_, _ = source.Read(data)
	return data
}

type entry struct {
	name string
	data []byte
}

func number(n uint64) []byte { return binary.AppendUvarint(nil, n) }

// rar5 writes the entries into volumes with at most room bytes of data each, stored as they are.
func rar5(room int64, entries ...entry) [][]byte {
	block := func(kind, flags uint64, fields []byte, data []byte) []byte {
		head := append(number(kind), number(flags)...)
		if data != nil {
			head = append(head, number(uint64(len(data)))...)
		}
		head = append(head, fields...)
		sized := append(number(uint64(len(head))), head...)
		out := binary.LittleEndian.AppendUint32(nil, crc32.ChecksumIEEE(sized))
		return append(append(out, sized...), data...)
	}
	var volumes [][]byte
	var volume []byte
	left := int64(0)
	begin := func(first bool) {
		volume = []byte("Rar!\x1a\x07\x01\x00")
		if first {
			volume = append(volume, block(1, 0, number(1), nil)...)
		} else {
			volume = append(volume, block(1, 0, append(number(3), number(uint64(len(volumes)))...), nil)...)
		}
		if left = room; len(volumes) >= 128 {
			left-- // All volumes have one size, and the number takes a byte more.
		}
	}
	end := func(more uint64) {
		volumes = append(volumes, append(volume, block(5, 0, number(more), nil)...))
	}
	begin(true)
	for _, e := range entries {
		for off, before := 0, false; ; before = true {
			size := int(min(left, int64(len(e.data)-off)))
			after := off+size < len(e.data)
			flags := uint64(2)
			if before {
				flags |= 8
			}
			if after {
				flags |= 0x10
			}
			fields := append(number(4), number(uint64(len(e.data)))...)
			fields = append(fields, number(0x20)...)
			sum := crc32.ChecksumIEEE(e.data)
			if after {
				sum = crc32.ChecksumIEEE(e.data[off : off+size])
			}
			fields = binary.LittleEndian.AppendUint32(fields, sum)
			fields = append(append(fields, number(0)...), number(1)...)
			fields = append(append(fields, number(uint64(len(e.name)))...), e.name...)
			data := e.data[off : off+size]
			if data == nil {
				data = []byte{}
			}
			volume = append(volume, block(2, flags, fields, data)...)
			off, left = off+size, left-int64(size)
			if !after {
				break
			}
			end(1)
			begin(false)
		}
	}
	end(0)
	return volumes
}

// rar4 is the same in the older format.
func rar4(room int64, entries ...entry) [][]byte {
	block := func(kind byte, flags uint16, fields []byte) []byte {
		head := []byte{kind}
		head = binary.LittleEndian.AppendUint16(head, flags)
		head = binary.LittleEndian.AppendUint16(head, uint16(7+len(fields)))
		head = append(head, fields...)
		return append(binary.LittleEndian.AppendUint16(nil, uint16(crc32.ChecksumIEEE(head))), head...)
	}
	var volumes [][]byte
	var volume []byte
	left := int64(0)
	begin := func() {
		flags := uint16(0x11)
		if len(volumes) == 0 {
			flags |= 0x100
		}
		volume = append([]byte("Rar!\x1a\x07\x00"), block(0x73, flags, make([]byte, 6))...)
		left = room
	}
	begin()
	for _, e := range entries {
		for off, before := 0, false; ; before = true {
			size := int(min(left, int64(len(e.data)-off)))
			after := off+size < len(e.data)
			flags := uint16(0x8000)
			if before {
				flags |= 1
			}
			if after {
				flags |= 2
			}
			var fields []byte
			fields = binary.LittleEndian.AppendUint32(fields, uint32(size))
			fields = binary.LittleEndian.AppendUint32(fields, uint32(len(e.data)))
			fields = append(fields, 3)
			sum := crc32.ChecksumIEEE(e.data)
			if after {
				sum = crc32.ChecksumIEEE(e.data[off : off+size])
			}
			fields = binary.LittleEndian.AppendUint32(fields, sum)
			fields = append(fields, 0, 0, 0x21, 0x50, 20, 0x30)
			fields = binary.LittleEndian.AppendUint16(fields, uint16(len(e.name)))
			fields = append(append(fields, 0xa4, 0x81, 0, 0), e.name...)
			volume = append(append(volume, block(0x74, flags, fields)...), e.data[off:off+size]...)
			off, left = off+size, left-int64(size)
			if !after {
				break
			}
			volumes = append(volumes, append(volume, block(0x7b, 1, nil)...))
			begin()
		}
	}
	return append(volumes, append(volume, block(0x7b, 0, nil)...))
}

func zipped(t *testing.T, method uint16, entries ...entry) []byte {
	t.Helper()
	var out bytes.Buffer
	w := zip.NewWriter(&out)
	for _, e := range entries {
		f, err := w.CreateHeader(&zip.FileHeader{Name: e.name, Method: method})
		if err == nil {
			_, err = f.Write(e.data)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func tarred(t *testing.T, entries ...entry) []byte {
	t.Helper()
	var out bytes.Buffer
	w := tar.NewWriter(&out)
	for _, e := range entries {
		if err := w.WriteHeader(&tar.Header{Name: e.name, Size: int64(len(e.data)), Mode: 0o600, Typeflag: tar.TypeReg}); err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write(e.data)
	}
	_ = w.Close()
	return out.Bytes()
}

func gzipped(data []byte) []byte {
	var out bytes.Buffer
	w := gzip.NewWriter(&out)
	_, _ = w.Write(data)
	_ = w.Close()
	return out.Bytes()
}

// shop is a server with files. It counts what it is asked for.
type shop struct {
	*httptest.Server
	mu    sync.Mutex
	files map[string][]byte
	asked map[string]int
	sent  atomic.Int64
	open  atomic.Int32 // answers that are on their way
	agent atomic.Value
}

func newShop(t *testing.T) *shop {
	s := &shop{files: map[string][]byte{}, asked: map[string]int{}}
	s.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/")
		s.mu.Lock()
		data, ok := s.files[name]
		s.asked[name]++
		s.mu.Unlock()
		s.open.Add(1)
		defer s.open.Add(-1)
		s.agent.Store(r.UserAgent())
		if r.Header.Get("Referer") != "" {
			http.Error(w, "whoever sent this knows an address it shouldn't", http.StatusTeapot)
			return
		}
		if to, ok := strings.CutPrefix(name, "leads-to/"); ok {
			http.Redirect(w, r, "/"+to, http.StatusFound)
			return
		}
		if !ok {
			http.NotFound(w, r)
			return
		}
		http.ServeContent(&counted{w, &s.sent}, r, "", time.Time{}, bytes.NewReader(data))
	}))
	t.Cleanup(s.Close)
	return s
}

func (s *shop) add(name string, data []byte) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.files[name] = data
	return s.URL + "/" + name
}

func (s *shop) take(name string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.files, name)
}

func (s *shop) requests() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	total := 0
	for _, n := range s.asked {
		total += n
	}
	return total
}

type counted struct {
	http.ResponseWriter
	sent *atomic.Int64
}

func (c *counted) Write(p []byte) (int, error) {
	n, err := c.ResponseWriter.Write(p)
	c.sent.Add(int64(n))
	return n, err
}

// newsServer speaks as much of the language of Usenet as is needed.
type newsServer struct {
	net.Listener
	mu       sync.Mutex
	articles map[string]string
	user     string
	pass     string
	asked    map[string]int
	open     int
	mostOpen int
	allowed  int
	conns    []net.Conn
}

func newNewsServer(t *testing.T, user, pass string) *newsServer {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	s := &newsServer{Listener: l, articles: map[string]string{}, user: user, pass: pass, asked: map[string]int{}, allowed: 1000}
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go s.serve(c)
		}
	}()
	t.Cleanup(func() { _ = l.Close(); s.hangUp() })
	return s
}

func (s *newsServer) hangUp() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, c := range s.conns {
		_ = c.Close()
	}
}

func (s *newsServer) serve(c net.Conn) {
	defer c.Close()
	s.mu.Lock()
	s.conns = append(s.conns, c)
	s.open++
	s.mostOpen = max(s.mostOpen, s.open)
	full := s.open > s.allowed
	s.mu.Unlock()
	defer func() { s.mu.Lock(); s.open--; s.mu.Unlock() }()
	if full {
		fmt.Fprint(c, "502 too many connections\r\n")
		return
	}
	fmt.Fprint(c, "200 welcome\r\n")
	known := s.user == ""
	for {
		text, err := readLine(c)
		if err != nil {
			return
		}
		switch command, rest, _ := strings.Cut(text, " "); command {
		case "AUTHINFO":
			if name, ok := strings.CutPrefix(rest, "USER "); ok && name == s.user {
				fmt.Fprint(c, "381 more\r\n")
			} else if pass, ok := strings.CutPrefix(rest, "PASS "); ok && pass == s.pass {
				known = true
				fmt.Fprint(c, "281 fine\r\n")
			} else {
				fmt.Fprint(c, "481 no\r\n")
			}
		case "BODY":
			id := strings.Trim(rest, "<>")
			s.mu.Lock()
			body, ok := s.articles[id]
			s.asked[id]++
			s.mu.Unlock()
			switch {
			case !known:
				fmt.Fprint(c, "480 who are you\r\n")
			case !ok:
				fmt.Fprint(c, "430 no such article\r\n")
			default:
				fmt.Fprintf(c, "222 0 <%s>\r\n%s.\r\n", id, body)
			}
		case "QUIT":
			fmt.Fprint(c, "205 bye\r\n")
			return
		}
	}
}

func readLine(r io.Reader) (string, error) {
	var text []byte
	one := make([]byte, 1)
	for {
		if _, err := io.ReadFull(r, one); err != nil {
			return "", err
		}
		if one[0] == '\n' {
			return strings.TrimSpace(string(text)), nil
		}
		text = append(text, one[0])
	}
}

func (s *newsServer) address(lines int) string {
	login := ""
	if s.user != "" {
		login = strings.ReplaceAll(s.user, "@", "%40") + ":" + strings.ReplaceAll(s.pass, "/", "%2F") + "@"
	}
	return fmt.Sprintf("nntp://%s%s/%d", login, s.Addr(), lines)
}

// post cuts a file into articles and returns what a list says about it.
func (s *newsServer) post(subject, name string, data []byte, piece int) string {
	count := (len(data) + piece - 1) / piece
	var list strings.Builder
	fmt.Fprintf(&list, `<file poster="somebody" date="1" subject="%s (1/%d)"><groups><group>alt.films</group></groups><segments>`, subject, count)
	for i := range count {
		part := data[i*piece : min((i+1)*piece, len(data))]
		id := fmt.Sprintf("%x-%d@films", crc32.ChecksumIEEE([]byte(subject+name)), i)
		s.mu.Lock()
		s.articles[id] = encoded(name, part, i+1, count, i*piece, len(data))
		s.mu.Unlock()
		fmt.Fprintf(&list, `<segment bytes="%d" number="%d">%s</segment>`, len(part)*51/50, i+1, id)
	}
	list.WriteString("</segments></file>\n")
	return list.String()
}

func (s *newsServer) lose(count int, part string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for id := range s.articles {
		if count > 0 && strings.Contains(id, part) {
			delete(s.articles, id)
			count--
		}
	}
}

func encoded(name string, part []byte, i, count, off, size int) string {
	var out strings.Builder
	fmt.Fprintf(&out, "=ybegin part=%d total=%d line=128 size=%d name=%s\r\n=ypart begin=%d end=%d\r\n", i, count, size, name, off+1, off+len(part))
	column := 0
	for _, b := range part {
		c := b + 42
		if column == 0 && c == '.' {
			out.WriteByte('.')
		}
		if c == 0 || c == '\r' || c == '\n' || c == '=' {
			out.WriteByte('=')
			c += 64
		}
		out.WriteByte(c)
		if column++; column == 128 {
			out.WriteString("\r\n")
			column = 0
		}
	}
	if column > 0 {
		out.WriteString("\r\n")
	}
	fmt.Fprintf(&out, "=yend size=%d part=%d pcrc32=%08x\r\n", len(part), i, crc32.ChecksumIEEE(part))
	return out.String()
}

func listOf(files ...string) []byte {
	return []byte("<?xml version=\"1.0\" encoding=\"iso-8859-1\" ?>\n<!DOCTYPE nzb PUBLIC \"-//newzBin//DTD NZB 1.1//EN\" \"http://www.newzbin.com/DTD/nzb/nzb-1.1.dtd\">\n" +
		"<nzb xmlns=\"http://www.newzbin.com/DTD/2003/nzb\"><head><meta type=\"title\">Caf\xe9</meta></head>" + strings.Join(files, "") + "</nzb>")
}
