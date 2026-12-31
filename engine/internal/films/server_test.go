package films

import (
	"net/http"
	"strings"
	"testing"
)

const film = "/films/ar/meta/movie/tt0068646.json"

func status(t *testing.T, f *Films) [3]bool {
	t.Helper()
	told := read(t, f, "/films")
	return [3]bool{told["ready"].(bool), told["own"].(bool), told["refused"].(bool)}
}

func TestOurServerAnswersWhoeverHasNoKey(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	if told := status(t, f); told != [3]bool{} {
		t.Errorf("without a key and a server: %v", told)
	}
	if answer := call(f, http.MethodGet, film, ""); answer.Code != http.StatusForbidden {
		t.Errorf("nobody can answer, and yet: %d", answer.Code)
	}

	f.server = server
	if told := status(t, f); told != [3]bool{true, false, false} {
		t.Errorf("with a server: %v", told)
	}
	meta := read(t, f, film)["meta"].(map[string]any)
	if meta["description"] != "زعيم كبير في السن." {
		t.Errorf("the film came as %v", meta)
	}
	if w.served == 0 || w.served != w.count() {
		t.Errorf("%d of %d questions went to our server", w.served, w.count())
	}
}

func TestAKeyOfTheirOwnGoesToTMDBAlone(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	f.server = server
	enter(t, f)
	if told := status(t, f); told != [3]bool{true, true, false} {
		t.Errorf("with a key of their own: %v", told)
	}
	read(t, f, film)
	if w.served != 0 {
		t.Errorf("our server was asked %d times all the same", w.served)
	}
	if answer := call(f, http.MethodPost, "/films/key", `{"key":""}`); answer.Code != http.StatusNoContent {
		t.Fatalf("the key can't be removed: %d", answer.Code)
	}
	if told := status(t, f); told != [3]bool{true, false, false} {
		t.Errorf("after the key is gone: %v", told)
	}
}

func TestOurServerStepsInForAKeyThatTMDBRefuses(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	f.server = server
	f.key.text = badKey // As if TMDB had forgotten it.
	read(t, f, film)
	direct := w.count() - w.served
	if w.served == 0 || direct == 0 {
		t.Fatalf("%d questions with the key, and %d to our server", direct, w.served)
	}
	if told := status(t, f); told != [3]bool{true, true, false} {
		t.Errorf("somebody still answers: %v", told)
	}
	read(t, f, "/films/ar/meta/series/tt1000000.json")
	if now := w.count() - w.served; now != direct {
		t.Error("TMDB is asked again with a key that it refused")
	}
}

func TestWithoutOurServerTheKeptAnswersStay(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	f.server = server
	read(t, f, film)
	w.set(func() { w.away = true })
	read(t, f, film)
	if answer := call(f, http.MethodGet, "/films/ar/meta/series/tt1000000.json", ""); answer.Code != http.StatusBadGateway {
		t.Errorf("what nobody kept is answered with %d", answer.Code)
	}
}

func TestTheKeyOfTheAppAnswersWhoeverHasNone(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	f.common = commonKey(goodKey)
	if told := status(t, f); told != [3]bool{true, false, false} {
		t.Errorf("with the key of the app: %v", told)
	}
	if meta := read(t, f, film)["meta"].(map[string]any); meta["description"] != "زعيم كبير في السن." {
		t.Errorf("the film came as %v", meta)
	}
	if text := call(f, http.MethodGet, "/films", "").Body.String(); strings.Contains(text, goodKey) {
		t.Error("the page gets to see the key of the app")
	}
}

func TestTheKeyOfTheAppStepsInForOneThatTMDBRefuses(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	f.common = commonKey(goodKey)
	f.key.text = badKey // As if TMDB had forgotten it.
	read(t, f, film)
	if told := status(t, f); told != [3]bool{true, true, false} {
		t.Errorf("somebody still answers: %v", told)
	}
}

func TestAppWhoseKeyIsRefusedAsksForOne(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	f.common = commonKey(badKey)
	if answer := call(f, http.MethodGet, film, ""); answer.Code != http.StatusForbidden || strings.Contains(answer.Body.String(), badKey) {
		t.Errorf("nobody can answer, and yet: %d", answer.Code)
	}
	if told := status(t, f); told != [3]bool{} {
		t.Errorf("a person without a key is not asked for one: %v", told)
	}
	before := w.count()
	if call(f, http.MethodGet, film, ""); w.count() != before {
		t.Error("TMDB is asked again with a key that it refused")
	}
	enter(t, f)
	read(t, f, film)

	f.key.text, f.server = badKey, server
	f.key.refused.Store(false)
	read(t, f, "/films/ar/meta/series/tt1000000.json")
	if w.served == 0 {
		t.Error("our server does not step in when both keys are refused")
	}
}

func TestBuildWithSomethingElseThanAKeyHasNone(t *testing.T) {
	for _, text := range []string{"", "key", goodKey + "\n", " " + goodKey} {
		if commonKey(text).get() != "" {
			t.Errorf("%q counts as a key", text)
		}
	}
}
