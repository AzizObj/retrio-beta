//go:build !windows

package gateway

// Other systems tell it in the environment.
func readSystem() settings { return settings{} }
