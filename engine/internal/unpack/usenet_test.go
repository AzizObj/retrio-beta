package unpack

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

type nzbRequest struct {
	NZB     string   `json:"nzbUrl"`
	Servers []string `json:"servers"`
}

func TestUsenet(t *testing.T) {
	data := film(2_500_000)
	volumes := rar5(300_000, entry{"abc.mkv", data})
	releases := map[string]func(s *newsServer) []string{
		"a film": func(s *newsServer) []string {
			return []string{
				s.post("a film [01/03] - &quot;A Film.par2&quot; yEnc", "A Film.par2", film(5000), 50_000),
				s.post("a film [02/03] - &quot;sample.mkv&quot; yEnc", "sample.mkv", film(9000), 50_000),
				s.post("a film [03/03] - &quot;A Film.mkv&quot; yEnc", "A Film.mkv", data, 50_000),
			}
		},
		"volumes in any order": func(s *newsServer) []string {
			var list []string
			for i, v := range volumes {
				i = (i*4 + 3) % len(volumes)
				v = volumes[i]
				list = append(list, s.post(fmt.Sprintf("&quot;film.part%02d.rar&quot; yEnc", i+1), "x", v, 50_000))
			}
			return list
		},
		"names only in the articles": func(s *newsServer) []string {
			var list []string
			for i, v := range volumes {
				list = append(list, s.post(fmt.Sprintf("&quot;%x&quot; yEnc", i*7919), fmt.Sprintf("film.part%02d.rar", i+1), v, 50_000))
			}
			return append(list, s.post("&quot;zzz&quot; yEnc", "film.vol01+2.par2", film(3_000_000), 50_000))
		},
		"no names at all": func(s *newsServer) []string {
			var list []string
			for i := range volumes {
				i = (i*4 + 2) % len(volumes)
				list = append(list, s.post(fmt.Sprintf("&quot;%x&quot; yEnc", i*7919), fmt.Sprintf("%x", i*31), volumes[i], 50_000))
			}
			return list
		},
	}
	for name, post := range releases {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			news, shop, s := newNewsServer(t, "me@home", "a/b:c"), newShop(t), newStation(t, false)
			address := s.create("nzb", nzbRequest{shop.add("a.nzb", listOf(post(news)...)), []string{news.address(6)}})
			s.watch(address, data)
			if news.mostOpen > 6 {
				t.Errorf("%d connections instead of 6", news.mostOpen)
			}
		})
	}
}

func TestASecondProvider(t *testing.T) {
	data := film(1_500_000)
	first, second := newNewsServer(t, "", ""), newNewsServer(t, "", "")
	list := listOf(first.post("&quot;film.mkv&quot;", "film.mkv", data, 50_000))
	second.post("&quot;film.mkv&quot;", "film.mkv", data, 50_000)
	first.lose(7, "-1")
	shop, s := newShop(t), newStation(t, false)
	nzb := shop.add("a.nzb", list)
	s.watch(s.create("nzb", nzbRequest{nzb, []string{first.address(4), second.address(4)}}), data)
	asked := 0
	second.mu.Lock()
	for _, n := range second.asked {
		asked += n
	}
	second.mu.Unlock()
	if asked == 0 || asked > 7 {
		t.Errorf("the second provider was asked for %d articles, 7 are missing", asked)
	}
	// One that can't be reached doesn't stop the other.
	_ = first.Listener.Close()
	first.hangUp()
	started := time.Now()
	s.watch(s.create("nzb", nzbRequest{nzb, []string{first.address(4), "nntp://wrong:wrong@127.0.0.1:1/3", second.address(4)}}), data)
	if took := time.Since(started); took > 10*time.Second {
		t.Errorf("it took %v", took)
	}
}

func TestFewerConnectionsThanPromised(t *testing.T) {
	data := film(1_500_000)
	news, shop, s := newNewsServer(t, "", ""), newShop(t), newStation(t, false)
	news.allowed = 2
	nzb := shop.add("a.nzb", listOf(news.post("&quot;film.mkv&quot;", "film.mkv", data, 50_000)))
	s.watch(s.create("nzb", nzbRequest{nzb, []string{news.address(20)}}), data)
}

func TestMissingArticles(t *testing.T) {
	data := film(3_000_000)
	news, shop, s := newNewsServer(t, "", ""), newShop(t), newStation(t, false)
	nzb := shop.add("a.nzb", listOf(news.post("&quot;film.mkv&quot;", "film.mkv", data, 10_000)))
	servers := []string{news.address(5)}
	news.lose(1, "-150@")
	_, got := get(t, s.create("nzb", nzbRequest{nzb, servers}), "")
	want := bytes.Clone(data)
	clear(want[1_500_000:1_510_000])
	if !bytes.Equal(got, want) {
		t.Error("a missing article isn't filled with zeros")
	}
	address := s.create("nzb", nzbRequest{nzb, servers})
	for i := range 8 { // The same hole again and again is one.
		if _, got := get(t, address, fmt.Sprintf("%d-%d", 1_500_000+i, 1_600_000)); !bytes.Equal(got, want[1_500_000+i:1_600_001]) {
			t.Fatal("jumping around a missing article ends the film")
		}
	}
	news.lose(1, "-0@")
	clear(want[:10_000])
	if _, got := get(t, s.create("nzb", nzbRequest{nzb + "?2", servers}), ""); !bytes.Equal(got, want) {
		t.Error("without its first article there is no film")
	}
	news.lose(50, "-1")
	r, err := http.Get(s.create("nzb", nzbRequest{nzb + "?3", servers}))
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	if n, err := new(bytes.Buffer).ReadFrom(r.Body); err == nil {
		t.Errorf("a film full of holes is played to the end: %d bytes", n)
	}
	news.lose(1000, "")
	if r, _ := get(t, s.create("nzb", nzbRequest{nzb + "?4", servers}), ""); r.StatusCode != http.StatusNotFound {
		t.Errorf("a film nobody has: %d", r.StatusCode)
	}
}

func TestPasswordsStaySecret(t *testing.T) {
	news, shop, s := newNewsServer(t, "me", "right"), newShop(t), newStation(t, false)
	nzb := shop.add("a.nzb", listOf(news.post("&quot;film.mkv&quot;", "film.mkv", film(1000), 100)))
	for _, server := range []string{
		strings.Replace(news.address(1), "right", "hunter2", 1), "nntp://me:hunter2@[broken", "http://me:hunter2@example.com/1",
		"nntp://me:hunter2@127.0.0.1:99999/1", "nntp://me:hunter2%0d%0aQUIT@" + news.Addr().String() + "/1",
	} {
		r, text := get(t, s.create("nzb", nzbRequest{nzb, []string{server}}), "")
		if r.StatusCode != http.StatusBadGateway || strings.Contains(string(text), "hunter2") {
			t.Errorf("%d: %s", r.StatusCode, text)
		}
	}
}

func TestReadList(t *testing.T) {
	news := newNewsServer(t, "", "")
	entries, _, err := readList(bytes.NewReader(listOf(news.post("(caf\xe9) &quot;a.mkv&quot; yEnc", "a.mkv", film(100), 30))))
	if err != nil || len(entries) != 1 || entries[0].name != "a.mkv" || len(entries[0].ids) != 4 {
		t.Errorf("%+v, %v", entries, err)
	}
	const head = `<nzb><head><meta type="password">open sesame</meta></head>`
	entries, password, err := readList(strings.NewReader(head + `<file subject="x"><segments><segment number="3">&lt;c@x&gt;</segment><segment number="1">a@x</segment></segments></file></nzb>`))
	if err != nil || password != "open sesame" || len(entries) != 1 || fmt.Sprint(entries[0].ids) != "[a@x  c@x]" {
		t.Errorf("%+v, %q, %v", entries, password, err)
	}
	for _, bad := range []string{
		"", "hello", "<nzb></nzb>", `<nzb><segment number="1">a</segment></nzb>`, `<nzb><file subject="x"></file></nzb>`,
		`<nzb><file><segments><segment number="999999999">a</segment></segments></file></nzb>`,
		`<nzb><file><segments><segment number="-1">a</segment></segments></file></nzb>`,
		`<nzb>` + strings.Repeat(`<file subject="x"/>`, maxFiles+1),
		`<nzb>` + strings.Repeat(`<file><segments><segment number="200000">a</segment></segments></file>`, 3) + `</nzb>`,
	} {
		if _, _, err := readList(strings.NewReader(bad)); err == nil {
			t.Errorf("%.60q is accepted", bad)
		}
	}
	for subject, want := range map[string]string{
		`[01/20] - "A Film.part01.rar" yEnc (1/50)`: "A Film.part01.rar", `(film.r05) [6/20]`: "film.r05",
		`some.film.2026.mkv yEnc (1/9)`: "some.film.2026.mkv", `nothing here`: "nothing here", `"..\..\evil.mkv"`: "evil.mkv",
	} {
		if got := nameIn(subject); got != want {
			t.Errorf("%s: %q instead of %q", subject, got, want)
		}
	}
}

func TestSharedIsGivenUp(t *testing.T) {
	var s shared[int]
	begun, ended := make(chan struct{}, 10), make(chan struct{}, 10)
	work := func(ctx context.Context) (int, error) {
		begun <- struct{}{}
		<-ctx.Done()
		ended <- struct{}{}
		return 0, ctx.Err()
	}
	ctx, leave := context.WithCancel(t.Context())
	other, stay := context.WithCancel(t.Context())
	results := make(chan error, 2)
	for _, ctx := range []context.Context{ctx, other} {
		go func() { _, err := s.get(ctx, work); results <- err }()
	}
	<-begun
	time.Sleep(20 * time.Millisecond)
	leave()
	<-results
	select {
	case <-ended:
		t.Fatal("it was given up although somebody waits")
	case <-time.After(30 * time.Millisecond):
	}
	stay()
	<-results
	<-ended
	if len(begun) != 0 {
		t.Error("it was done twice")
	}
	if n, err := s.get(t.Context(), func(context.Context) (int, error) { return 7, nil }); n != 7 || err != nil {
		t.Errorf("the next one gets %d, %v", n, err)
	}
	if n, _ := s.get(t.Context(), nil); n != 7 {
		t.Errorf("it isn't kept: %d", n)
	}
	// It is done in the moment the last one leaves. What came out can't read any more.
	var late shared[int]
	go2, done := make(chan struct{}), make(chan struct{})
	gone, bye := context.WithCancel(t.Context())
	go func() {
		defer close(done)
		_, _ = late.get(gone, func(context.Context) (int, error) { <-go2; return 1, nil })
	}()
	time.Sleep(20 * time.Millisecond)
	bye()
	<-done
	close(go2)
	if n, err := late.get(t.Context(), func(context.Context) (int, error) { return 2, nil }); n != 2 || err != nil {
		t.Errorf("the next one gets what was given up: %d, %v", n, err)
	}
	if _, err := new(shared[int]).get(t.Context(), func(context.Context) (int, error) { panic("damaged") }); err == nil {
		t.Error("a panic counts as an answer")
	}
}

func TestNobodyUsesAResultThatArrivesAfterTheLastViewerLeft(t *testing.T) {
	start, finish, discarded := make(chan struct{}), make(chan struct{}), make(chan int, 1)
	s := &shared[int]{discard: func(n int) { discarded <- n }}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan error, 1)
	go func() {
		_, err := s.get(ctx, func(context.Context) (int, error) {
			close(start)
			<-finish
			return 42, nil
		})
		done <- err
	}()
	<-start
	cancel()
	if err := <-done; err != context.Canceled {
		t.Errorf("the viewer got %v", err)
	}
	close(finish)
	select {
	case n := <-discarded:
		if n != 42 {
			t.Errorf("discarded %d", n)
		}
	case <-time.After(time.Second):
		t.Error("the unused result was kept")
	}
}

func TestAnArticleThatBelongsAtTheStartIsNotPlayedInTheMiddle(t *testing.T) {
	const piece = 1000
	data := film(4 * piece)
	news, shop, s := newNewsServer(t, "", ""), newShop(t), newStation(t, false)
	list := listOf(news.post("&quot;film.mkv&quot;", "film.mkv", data, piece))
	entries, _, err := readList(bytes.NewReader(list))
	if err != nil {
		t.Fatal(err)
	}
	news.mu.Lock()
	news.articles[entries[0].ids[1]] = news.articles[entries[0].ids[0]]
	news.mu.Unlock()
	url := s.create("nzb", nzbRequest{shop.add("film.nzb", list), []string{news.address(2)}})
	r, got := get(t, url, "1000-1999")
	if r.StatusCode != http.StatusPartialContent || !bytes.Equal(got, make([]byte, piece)) {
		t.Errorf("wrong article played: status %d, %d bytes", r.StatusCode, len(got))
	}
}
