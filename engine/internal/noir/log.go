package noir

import (
	"io"
	"log/slog"
	"regexp"
)

var (
	addressInText = regexp.MustCompile(`(?i)\b([a-z][a-z0-9+.-]*://)([^/\s"'<>?#]*@)?([^/\s"'<>?#]*)[^\s"'<>]*`)
	magnetInText  = regexp.MustCompile(`(?i)\bmagnet:[^\s"'<>]*`)
	// An address inside of another one.
	escapedInText = regexp.MustCompile(`(?i)\b[a-z][a-z0-9+.-]*%3a%2f%2f[^\s"'<>]*`)
	hashInText    = regexp.MustCompile(`\b[0-9a-fA-F]{40}\b`)
)

// clean keeps the server of an address and drops the rest. Links of paid services have the key of the
// account in them, and a log is what people send to others when they need help.
func clean(text string) string {
	text = addressInText.ReplaceAllString(text, "$1$3/…")
	text = magnetInText.ReplaceAllString(text, "magnet:…")
	text = escapedInText.ReplaceAllString(text, "…")
	return hashInText.ReplaceAllString(text, "…")
}

// SetupLog sends what is worth knowing to w, without addresses.
func SetupLog(w io.Writer) {
	slog.SetDefault(slog.New(slog.NewTextHandler(w, &slog.HandlerOptions{
		Level: slog.LevelWarn,
		ReplaceAttr: func(_ []string, attr slog.Attr) slog.Attr {
			switch attr.Value.Kind() {
			case slog.KindString:
				attr.Value = slog.StringValue(clean(attr.Value.String()))
			case slog.KindAny:
				attr.Value = slog.StringValue(clean(attr.Value.String()))
			}
			return attr
		},
	})))
}
