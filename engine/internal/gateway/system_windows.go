package gateway

import "golang.org/x/sys/windows/registry"

// readSystem reads what Settings → Network → Proxy says. A script that chooses the proxy is not run here.
func readSystem() settings {
	key, err := registry.OpenKey(registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Internet Settings`, registry.QUERY_VALUE)
	if err != nil {
		return settings{}
	}
	defer func() { _ = key.Close() }()
	if on, _, err := key.GetIntegerValue("ProxyEnable"); err != nil || on == 0 {
		return settings{}
	}
	servers, _, _ := key.GetStringValue("ProxyServer")
	except, _, _ := key.GetStringValue("ProxyOverride")
	return parse(servers, except)
}
