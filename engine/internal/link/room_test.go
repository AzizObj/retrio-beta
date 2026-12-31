package link

import (
	"bytes"
	"io"
	"net/http"
	"testing"
)

// The memory of a small device is for the app and its player, too.
func TestASmallDeviceHoldsLessOfAFilm(t *testing.T) {
	const room = 64 * mega
	s, h := newFar(t, 160*mega), newHere(t)
	h.links.Room = room
	player := h.watch(t, s, s.link(), 0, mega)
	defer player.Close()
	f, err := h.links.film(s.link(), true)
	if err != nil {
		t.Fatal(err)
	}
	defer h.links.giveBack(f)
	held := func() int {
		f.mu.Lock()
		defer f.mu.Unlock()
		return (len(f.blocks) + len(f.spare)) * blockSize
	}
	most := 0
	got := make([]byte, 4*mega)
	for at := mega; at < len(s.film); at += len(got) {
		got = got[:min(len(got), len(s.film)-at)]
		if _, err := io.ReadFull(player, got); err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(got, s.film[at:at+len(got)]) {
			t.Fatalf("the bytes after %d MB are not those of the film", at/mega)
		}
		most = max(most, held())
	}
	// What was forgotten is used again, so it still takes its place.
	if most > room+room/forgottenPart {
		t.Errorf("the film took %d MB, and it may take %d", most/mega, room/mega)
	}
	// The viewer goes back to the start, which isn't here any more.
	h.expect(t, s, s.link(), 20*mega, 22*mega)
}

// Whoever hears the sound further on reads hundreds of megabytes of a large film. What the player holds next to the
// viewer is heard from here too, so it may not go away for that.
func TestGuestsTakeNoMemoryFromWhatThePlayerHolds(t *testing.T) {
	const room = 64 * mega
	s, h := newFar(t, 300*mega), newHere(t)
	h.links.Room = room
	player := h.watch(t, s, s.link(), 0, mega)
	defer player.Close()
	read := func(from, to int) {
		t.Helper()
		got := make([]byte, to-from)
		if _, err := io.ReadFull(player, got); err != nil || !bytes.Equal(got, s.film[from:to]) {
			t.Fatalf("the player did not get the film from %d MB on: %v", from/mega, err)
		}
	}
	isHeld := func(from, to int) {
		t.Helper()
		for at := from; at < to; at += mega {
			if answer := h.held(t, s, at, 1000); answer.StatusCode != http.StatusPartialContent {
				t.Errorf("%d MB of the film are gone, and the player read them just now", at/mega)
			}
		}
	}
	read(mega, 40*mega)
	for _, at := range []int{150 * mega, 190 * mega, 230 * mega} {
		h.glance(t, s, at, 24*mega)
	}
	isHeld(8*mega, 40*mega)

	// The sound of that is heard now. It doesn't stay longer for it than what comes after.
	if _, err := io.Copy(io.Discard, h.held(t, s, 8*mega, 20*mega).Body); err != nil {
		t.Fatal(err)
	}
	read(40*mega, 70*mega)
	isHeld(35*mega, 70*mega)
}
