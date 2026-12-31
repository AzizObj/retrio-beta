package netguard

import (
	"fmt"
	"net/url"
	"strings"
)

const (
	digits  = "0123456789"
	letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
	// What an address may have in its path besides these.
	marks = "/%-_.~!$&'()*+,;=:@[]"
)

// Tidy escapes what came without it in the path of an address, like the | in the name of a film. For one of these
// letters Go writes the whole path anew, and a %2F in it becomes a / on the way.
func Tidy(address *url.URL) *url.URL {
	if address.RawPath == "" {
		return address
	}
	var path strings.Builder
	for _, letter := range []byte(address.RawPath) {
		if strings.IndexByte(digits+letters+marks, letter) < 0 {
			fmt.Fprintf(&path, "%%%02X", letter)
			continue
		}
		path.WriteByte(letter)
	}
	address.RawPath = path.String()
	return address
}
