// Package lz unpacks the texts that Stremio packs into addresses with lz-string.
package lz

import (
	"errors"
	"strings"
	"unicode/utf16"
)

var (
	errDamaged = errors.New("lz: the text is damaged")
	// ErrTooLong is for a text that would be longer than allowed.
	ErrTooLong = errors.New("lz: the text is too long")
)

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$"

// bits reads numbers out of a packed text. Every character holds six bits.
type bits struct {
	text  string
	at    int
	value int
	mask  int
}

func (b *bits) read(count int) (int, error) {
	number := 0
	for i := range count {
		if b.mask == 0 {
			if b.at == len(b.text) {
				return 0, errDamaged
			}
			if b.value = strings.IndexByte(alphabet, b.text[b.at]); b.value < 0 {
				return 0, errDamaged
			}
			b.at++
			b.mask = 32
		}
		if b.value&b.mask != 0 {
			number |= 1 << i
		}
		b.mask >>= 1
	}
	return number, nil
}

// The numbers with a meaning of their own.
const (
	short = 0 // A character of 8 bits follows.
	long  = 1 // A character of 16 bits follows.
	end   = 2
)

// entry is a word of the dictionary. Every word is a piece of what was written before.
type entry struct{ at, length int }

// Decode unpacks text. The result has at most limit characters: a few packed ones can stand for
// thousands of millions.
func Decode(text string, limit int) (string, error) {
	in := bits{text: strings.ReplaceAll(text, " ", "+")}
	var out []uint16
	words := make([]entry, 3, 64) // The first three numbers aren't words.
	width, room := 2, 1           // How many bits a number has, and how many new words until it is one more.
	grow := func() {
		if room--; room == 0 {
			room = 1 << width
			width++
		}
	}

	var last entry
	for {
		number, err := in.read(width)
		if err != nil {
			return "", err
		}
		if number == end {
			return string(utf16.Decode(out)), nil
		}
		start := len(out)
		word := entry{start, 1}
		switch {
		case number == short || number == long:
			character, err := in.read(8 << number)
			if err != nil {
				return "", err
			}
			out = append(out, uint16(character))
			words = append(words, word)
			grow()
		case number < len(words):
			word = words[number]
		case number == len(words) && last.length > 0:
			word = entry{last.at, last.length + 1} // The word that is added below.
		default:
			return "", errDamaged
		}
		if start+word.length > limit {
			return "", ErrTooLong
		}
		if word.at != start {
			for i := range word.length {
				out = append(out, out[word.at+i])
			}
		}
		if last.length > 0 {
			words = append(words, entry{last.at, last.length + 1})
			grow()
		}
		last = entry{start, word.length}
	}
}
