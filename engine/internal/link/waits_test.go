package link

import (
	"net/http"
	"testing"
)

func TestTellsWhenThePlayerWaits(t *testing.T) {
	links := New(false)
	defer links.Close()
	if links.PlayerWaits() {
		t.Fatal("nobody watches")
	}
	f := newFilm(http.Client{}, "http://127.0.0.1/film", newGate())
	links.films["film"] = f
	player := &reader{end: 1 << 30, isWaiting: true}
	f.readers = append(f.readers, player)
	if !links.PlayerWaits() {
		t.Error("the player waits")
	}
	player.isWaiting = false
	if links.PlayerWaits() {
		t.Error("the player has enough")
	}
	player.isWaiting, player.isGuest = true, true
	if links.PlayerWaits() {
		t.Error("only the pictures of the seek bar wait")
	}
	f.readers = nil
}
