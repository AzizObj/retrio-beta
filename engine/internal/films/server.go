package films

// ourServer asks TMDB with one key for everybody, so that nobody has to bring one. This is where its films are, without a slash
// at the end. It is empty as long as there is none.
const ourServer = ""

// builtInKey is the key of the app itself, for everybody who has none. It is in no file of the source: the build gives it with
// -ldflags "-X …/internal/films.builtInKey=…". Whoever takes the app apart can read it, so it must be a key that may be lost.
var builtInKey string

// source is who answers a question: TMDB itself, for a key, or our server, which has its own and gets none.
type source struct{ address, key string }

func (f *Films) source() (source, error) {
	for _, k := range []*key{f.key, f.common} {
		if text := k.get(); text != "" && !k.refused.Load() {
			return source{f.tmdb, text}, nil
		}
	}
	switch {
	case f.server != "":
		return source{address: f.server}, nil
	case f.key.get() != "":
		return source{}, errRefused
	}
	return source{}, errNoKey
}

// commonKey takes the key of the build, unless it does not look like one.
func commonKey(text string) *key {
	if !looksLikeKey(text) {
		text = ""
	}
	return &key{text: text}
}
