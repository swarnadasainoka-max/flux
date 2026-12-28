package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"
)

const (
	bridgeVersion = "2.0.0"
	defaultPort   = 4789
	fluxAppOrigin = "https://flux-ai-ide.vercel.app"
)

type Config struct {
	Token      string `json:"token"`
	DefaultCwd string `json:"defaultCwd"`
}

var (
	bridgeToken string
	defaultCwd  string
	configPath  string
)

var (
	vercelOriginRe = regexp.MustCompile(`^https://[a-z0-9-]+\.vercel\.app$`)
	localOriginRe  = regexp.MustCompile(`^http://(localhost|127\.0\.0\.1)(:\d+)?$`)
)

func generateToken() string {
	b := make([]byte, 18)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("fluxpc_%d", time.Now().UnixNano())
	}
	return "fluxpc_" + hex.EncodeToString(b)
}

func loadOrCreateConfig() Config {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		home = "."
	}
	cfgDir := filepath.Join(home, ".flux-ai")
	_ = os.MkdirAll(cfgDir, 0o700)
	configPath = filepath.Join(cfgDir, "config.json")

	var cfg Config
	if raw, err := os.ReadFile(configPath); err == nil {
		_ = json.Unmarshal(raw, &cfg)
	}

	if envTok := strings.TrimSpace(os.Getenv("FLUX_PC_TOKEN")); envTok != "" {
		cfg.Token = envTok
	} else if len(os.Args) > 1 && strings.HasPrefix(os.Args[1], "fluxpc_") {
		cfg.Token = strings.TrimSpace(os.Args[1])
	}

	if cfg.Token == "" {
		cfg.Token = generateToken()
	}

	if envCwd := strings.TrimSpace(os.Getenv("FLUX_PC_CWD")); envCwd != "" {
		cfg.DefaultCwd = envCwd
	}
	if cfg.DefaultCwd == "" {
		projDir := filepath.Join(home, "FluxProjects")
		_ = os.MkdirAll(projDir, 0o755)
		cfg.DefaultCwd = projDir
	}

	if out, err := json.MarshalIndent(cfg, "", "  "); err == nil {
		_ = os.WriteFile(configPath, out, 0o600)
	}
	return cfg
}

func detectInstalledTools() []string {
	candidates := []string{
		"python", "python3", "pip", "pip3",
		"node", "npm", "npx", "pnpm", "yarn",
		"git", "go", "rustc", "cargo",
		"java", "javac", "mvn", "gradle",
		"gcc", "g++", "clang", "cmake",
		"dotnet", "php", "composer", "ruby", "gem",
		"docker", "code", "winget", "choco",
	}
	var found []string
	seen := map[string]bool{}
	for _, name := range candidates {
		if _, err := exec.LookPath(name); err == nil {
			if !seen[name] {
				seen[name] = true
				found = append(found, name)
			}
		}
	}
	return found
}

func isAllowedOrigin(origin string) bool {
	if origin == "" {
		return true
	}
	lower := strings.ToLower(origin)
	return lower == fluxAppOrigin || vercelOriginRe.MatchString(lower) || localOriginRe.MatchString(lower)
}

func setCors(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if origin != "" && isAllowedOrigin(origin) {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
	}
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
	w.Header().Set("Access-Control-Allow-Private-Network", "true")
	w.Header().Set("Access-Control-Max-Age", "600")
}

func sendJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func readJSON(r *http.Request, dst any) error {
	defer r.Body.Close()
	body, err := io.ReadAll(io.LimitReader(r.Body, 25<<20))
	if err != nil {
		return err
	}
	if len(bytes.TrimSpace(body)) == 0 {
		return nil
	}
	return json.Unmarshal(body, dst)
}

func resolvePath(p string) string {
	p = strings.TrimSpace(p)
	if p == "" {
		return defaultCwd
	}
	if filepath.IsAbs(p) {
		return filepath.Clean(p)
	}
	return filepath.Clean(filepath.Join(defaultCwd, p))
}

func encodePowerShell(script string) string {
	// UTF-16LE base64 for powershell -EncodedCommand
	runes := []rune(script)
	buf := make([]byte, 0, len(runes)*2)
	for _, r := range runes {
		u := uint16(r)
		buf = append(buf, byte(u), byte(u>>8))
	}
	return base64.StdEncoding.EncodeToString(buf)
}

func runPowerShell(ctx context.Context, script string) (string, string, error) {
	encoded := encodePowerShell(script)
	cmd := exec.CommandContext(ctx, "powershell.exe",
		"-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded)
	var outBuf, errBuf bytes.Buffer
	cmd.Stdout = &outBuf
	cmd.Stderr = &errBuf
	err := cmd.Run()
	return outBuf.String(), errBuf.String(), err
}

func runShellCommand(command, cwd, shell string, timeoutMs int) map[string]any {
	if timeoutMs < 5000 {
		timeoutMs = 120000
	}
	if timeoutMs > 600000 {
		timeoutMs = 600000
	}
	workDir := resolvePath(cwd)
	_ = os.MkdirAll(workDir, 0o755)

	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(timeoutMs)*time.Millisecond)
	defer cancel()

	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		if strings.EqualFold(shell, "powershell") || strings.EqualFold(shell, "pwsh") {
			cmd = exec.CommandContext(ctx, "powershell.exe",
				"-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command)
		} else {
			cmd = exec.CommandContext(ctx, "cmd.exe", "/C", command)
		}
	} else {
		sh := "bash"
		if _, err := exec.LookPath("bash"); err != nil {
			sh = "sh"
		}
		cmd = exec.CommandContext(ctx, sh, "-lc", command)
	}
	cmd.Dir = workDir

	var outBuf, errBuf bytes.Buffer
	cmd.Stdout = &outBuf
	cmd.Stderr = &errBuf

	err := cmd.Run()
	stdout := outBuf.String()
	stderr := errBuf.String()
	if len(stdout) > 48000 {
		stdout = stdout[:48000] + "\n... [output truncated]"
	}
	if len(stderr) > 24000 {
		stderr = stderr[:24000] + "\n... [stderr truncated]"
	}

	exitCode := 0
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			exitCode = exitErr.ExitCode()
		} else {
			exitCode = 1
			if stderr == "" {
				stderr = err.Error()
			}
		}
	}

	return map[string]any{
		"ok":       err == nil,
		"exitCode": exitCode,
		"cwd":      workDir,
		"stdout":   stdout,
		"stderr":   stderr,
	}
}

func handleInstall(manager, pkg, cwd string, global bool) map[string]any {
	pkg = strings.TrimSpace(pkg)
	manager = strings.ToLower(strings.TrimSpace(manager))
	if pkg == "" {
		return map[string]any{"ok": false, "error": "Missing package name"}
	}

	var cmdStr string
	switch manager {
	case "winget":
		if strings.Contains(pkg, ".") {
			cmdStr = fmt.Sprintf(`winget install --id "%s" -e --accept-package-agreements --accept-source-agreements`, pkg)
		} else {
			cmdStr = fmt.Sprintf(`winget install "%s" --accept-package-agreements --accept-source-agreements`, pkg)
		}
	case "choco":
		cmdStr = fmt.Sprintf(`choco install -y %s`, pkg)
	case "npm":
		if global {
			cmdStr = fmt.Sprintf(`npm install -g %s`, pkg)
		} else {
			cmdStr = fmt.Sprintf(`npm install %s`, pkg)
		}
	case "pip", "pip3":
		if runtime.GOOS == "windows" {
			cmdStr = fmt.Sprintf(`python -m pip install %s`, pkg)
		} else {
			cmdStr = fmt.Sprintf(`python3 -m pip install %s`, pkg)
		}
	case "cargo":
		cmdStr = fmt.Sprintf(`cargo install %s`, pkg)
	case "go":
		cmdStr = fmt.Sprintf(`go get %s`, pkg)
	case "dotnet":
		cmdStr = fmt.Sprintf(`dotnet add package %s`, pkg)
	case "composer":
		cmdStr = fmt.Sprintf(`composer require %s`, pkg)
	case "gem":
		cmdStr = fmt.Sprintf(`gem install %s`, pkg)
	case "apt":
		cmdStr = fmt.Sprintf(`sudo apt-get update && sudo apt-get install -y %s`, pkg)
	default:
		return map[string]any{"ok": false, "error": "Unsupported package manager: " + manager}
	}

	res := runShellCommand(cmdStr, cwd, "", 480000)
	res["command"] = cmdStr
	res["manager"] = manager
	return res
}

func captureScreenshot() map[string]any {
	tmpFile := filepath.Join(os.TempDir(), fmt.Sprintf("flux-screen-%d.png", time.Now().UnixNano()))
	defer os.Remove(tmpFile)

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	if runtime.GOOS == "windows" {
		safeTmp := strings.ReplaceAll(tmpFile, `'`, `''`)
		ps := fmt.Sprintf(`
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$maxW = 1280
if ($bounds.Width -gt $maxW) {
  $newH = [int]($bounds.Height * ($maxW / $bounds.Width))
  $scaled = New-Object System.Drawing.Bitmap($maxW, $newH)
  $sg = [System.Drawing.Graphics]::FromImage($scaled)
  $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $sg.DrawImage($bmp, 0, 0, $maxW, $newH)
  $scaled.Save('%s', [System.Drawing.Imaging.ImageFormat]::Png)
  $sg.Dispose()
  $scaled.Dispose()
} else {
  $bmp.Save('%s', [System.Drawing.Imaging.ImageFormat]::Png)
}
$g.Dispose()
$bmp.Dispose()
Write-Output "$($bounds.Width)x$($bounds.Height)"
`, safeTmp, safeTmp)

		stdout, stderr, err := runPowerShell(ctx, ps)
		if err != nil {
			return map[string]any{"ok": false, "error": strings.TrimSpace(stderr + " " + err.Error())}
		}
		data, err := os.ReadFile(tmpFile)
		if err != nil {
			return map[string]any{"ok": false, "error": err.Error()}
		}
		w, h := 0, 0
		parts := strings.Split(strings.TrimSpace(stdout), "x")
		if len(parts) == 2 {
			w, _ = strconv.Atoi(parts[0])
			h, _ = strconv.Atoi(parts[1])
		}
		return map[string]any{
			"ok":          true,
			"mimeType":    "image/png",
			"width":       w,
			"height":      h,
			"imageBase64": base64.StdEncoding.EncodeToString(data),
		}
	}

	if runtime.GOOS == "darwin" {
		if err := exec.CommandContext(ctx, "screencapture", "-x", "-t", "png", tmpFile).Run(); err != nil {
			return map[string]any{"ok": false, "error": err.Error()}
		}
	} else {
		cmd := exec.CommandContext(ctx, "bash", "-lc", fmt.Sprintf(`scrot "%s" || gnome-screenshot -f "%s" || import -window root "%s"`, tmpFile, tmpFile, tmpFile))
		if err := cmd.Run(); err != nil {
			return map[string]any{"ok": false, "error": "Install scrot or imagemagick for Linux screenshots: " + err.Error()}
		}
	}
	data, err := os.ReadFile(tmpFile)
	if err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	return map[string]any{
		"ok":          true,
		"mimeType":    "image/png",
		"imageBase64": base64.StdEncoding.EncodeToString(data),
	}
}

func performMouse(action string, x, y int, button string, delta int) map[string]any {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if button == "" {
		button = "left"
	}

	if runtime.GOOS == "windows" {
		downFlag, upFlag := "0x0002", "0x0004"
		if button == "right" {
			downFlag, upFlag = "0x0008", "0x0010"
		}
		var steps []string
		if x >= 0 && y >= 0 {
			steps = append(steps, fmt.Sprintf("[FluxWin]::SetCursorPos(%d, %d) | Out-Null", x, y))
		}
		switch action {
		case "click":
			steps = append(steps,
				fmt.Sprintf("[FluxWin]::mouse_event(%s, 0, 0, 0, 0)", downFlag),
				"Start-Sleep -Milliseconds 30",
				fmt.Sprintf("[FluxWin]::mouse_event(%s, 0, 0, 0, 0)", upFlag),
			)
		case "double_click":
			steps = append(steps,
				fmt.Sprintf("[FluxWin]::mouse_event(%s, 0, 0, 0, 0)", downFlag),
				fmt.Sprintf("[FluxWin]::mouse_event(%s, 0, 0, 0, 0)", upFlag),
				"Start-Sleep -Milliseconds 70",
				fmt.Sprintf("[FluxWin]::mouse_event(%s, 0, 0, 0, 0)", downFlag),
				fmt.Sprintf("[FluxWin]::mouse_event(%s, 0, 0, 0, 0)", upFlag),
			)
		case "down":
			steps = append(steps, fmt.Sprintf("[FluxWin]::mouse_event(%s, 0, 0, 0, 0)", downFlag))
		case "up":
			steps = append(steps, fmt.Sprintf("[FluxWin]::mouse_event(%s, 0, 0, 0, 0)", upFlag))
		case "scroll":
			if delta == 0 {
				delta = -120
			}
			steps = append(steps, fmt.Sprintf("[FluxWin]::mouse_event(0x0800, 0, 0, %d, 0)", delta))
		}
		ps := `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class FluxWin {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, int dwData, int dwExtraInfo);
}
"@
` + strings.Join(steps, "\n")

		_, stderr, err := runPowerShell(ctx, ps)
		if err != nil {
			return map[string]any{"ok": false, "error": strings.TrimSpace(stderr + " " + err.Error())}
		}
		return map[string]any{"ok": true, "action": action, "x": x, "y": y}
	}

	if runtime.GOOS == "linux" {
		btn := "1"
		if button == "right" {
			btn = "3"
		}
		var parts []string
		if x >= 0 && y >= 0 {
			parts = append(parts, fmt.Sprintf("xdotool mousemove %d %d", x, y))
		}
		if action == "click" {
			parts = append(parts, "xdotool click "+btn)
		} else if action == "double_click" {
			parts = append(parts, "xdotool click --repeat 2 "+btn)
		}
		if len(parts) > 0 {
			if err := exec.CommandContext(ctx, "bash", "-lc", strings.Join(parts, " && ")).Run(); err != nil {
				return map[string]any{"ok": false, "error": err.Error()}
			}
		}
		return map[string]any{"ok": true, "action": action, "x": x, "y": y}
	}

	return map[string]any{"ok": false, "error": "Mouse automation requires Windows or Linux xdotool"}
}

func mapVirtualKey(k string) int {
	upper := strings.ToUpper(strings.TrimSpace(k))
	special := map[string]int{
		"BACKSPACE": 0x08, "TAB": 0x09, "ENTER": 0x0D, "RETURN": 0x0D,
		"SHIFT": 0x10, "CTRL": 0x11, "CONTROL": 0x11, "ALT": 0x12,
		"ESC": 0x1B, "ESCAPE": 0x1B, "SPACE": 0x20, " ": 0x20,
		"LEFT": 0x25, "UP": 0x26, "RIGHT": 0x27, "DOWN": 0x28,
		"DELETE": 0x2E, "F1": 0x70, "F2": 0x71, "F3": 0x72, "F4": 0x73,
		"F5": 0x74, "F11": 0x7A, "F12": 0x7B,
	}
	if code, ok := special[upper]; ok {
		return code
	}
	if len(upper) == 1 {
		ch := upper[0]
		if (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') {
			return int(ch)
		}
	}
	return 0
}

func performKeyboard(action, keys, text string, holdMs int) map[string]any {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	if runtime.GOOS == "windows" {
		if action == "hold" || holdMs > 0 {
			vk := mapVirtualKey(keys)
			if vk == 0 {
				return map[string]any{"ok": false, "error": "Unsupported key for hold: " + keys}
			}
			if holdMs < 30 {
				holdMs = 250
			}
			if holdMs > 5000 {
				holdMs = 5000
			}
			ps := fmt.Sprintf(`
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class FluxKbd {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@
[FluxKbd]::keybd_event(%d, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds %d
[FluxKbd]::keybd_event(%d, 0, 2, [UIntPtr]::Zero)
`, vk, holdMs, vk)
			_, stderr, err := runPowerShell(ctx, ps)
			if err != nil {
				return map[string]any{"ok": false, "error": strings.TrimSpace(stderr + " " + err.Error())}
			}
			return map[string]any{"ok": true, "action": "hold", "keys": keys, "holdMs": holdMs}
		}

		payload := text
		if action == "press" {
			keyMap := map[string]string{
				"enter": "{ENTER}", "return": "{ENTER}", "tab": "{TAB}",
				"escape": "{ESC}", "esc": "{ESC}", "space": " ",
				"backspace": "{BACKSPACE}", "delete": "{DELETE}",
				"up": "{UP}", "down": "{DOWN}", "left": "{LEFT}", "right": "{RIGHT}",
			}
			if mapped, ok := keyMap[strings.ToLower(strings.TrimSpace(keys))]; ok {
				payload = mapped
			} else {
				payload = keys
			}
		}
		safe := strings.ReplaceAll(payload, `'`, `''`)
		ps := fmt.Sprintf(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('%s')`, safe)
		_, stderr, err := runPowerShell(ctx, ps)
		if err != nil {
			return map[string]any{"ok": false, "error": strings.TrimSpace(stderr + " " + err.Error())}
		}
		return map[string]any{"ok": true, "action": action}
	}

	if runtime.GOOS == "linux" {
		var cmdStr string
		if action == "type" {
			safe := strings.ReplaceAll(text, `"`, `\"`)
			cmdStr = fmt.Sprintf(`xdotool type --delay 25 "%s"`, safe)
		} else {
			cmdStr = fmt.Sprintf(`xdotool key %s`, keys)
		}
		if err := exec.CommandContext(ctx, "bash", "-lc", cmdStr).Run(); err != nil {
			return map[string]any{"ok": false, "error": err.Error()}
		}
		return map[string]any{"ok": true, "action": action}
	}

	return map[string]any{"ok": false, "error": "Keyboard automation requires Windows or Linux xdotool"}
}

func toggleWindowsStartup(enable bool) map[string]any {
	if runtime.GOOS != "windows" {
		return map[string]any{"ok": false, "error": "Windows startup shortcut is only supported on Windows"}
	}
	exePath, err := os.Executable()
	if err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if !enable {
		ps := `$p = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\FluxPCBridge.lnk'; if (Test-Path $p) { Remove-Item $p -Force }`
		_, stderr, err := runPowerShell(ctx, ps)
		if err != nil {
			return map[string]any{"ok": false, "error": strings.TrimSpace(stderr + " " + err.Error())}
		}
		return map[string]any{"ok": true, "enabled": false}
	}

	safeExe := strings.ReplaceAll(exePath, `'`, `''`)
	ps := fmt.Sprintf(`
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut((Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\FluxPCBridge.lnk'))
$lnk.TargetPath = '%s'
$lnk.Arguments = '--silent'
$lnk.WorkingDirectory = Split-Path '%s'
$lnk.Save()
`, safeExe, safeExe)
	_, stderr, err := runPowerShell(ctx, ps)
	if err != nil {
		return map[string]any{"ok": false, "error": strings.TrimSpace(stderr + " " + err.Error())}
	}
	return map[string]any{"ok": true, "enabled": true}
}

func openTarget(target string) error {
	switch runtime.GOOS {
	case "windows":
		return exec.Command("cmd.exe", "/C", "start", "", target).Start()
	case "darwin":
		return exec.Command("open", target).Start()
	default:
		return exec.Command("xdg-open", target).Start()
	}
}

func main() {
	cfg := loadOrCreateConfig()
	bridgeToken = cfg.Token
	defaultCwd = cfg.DefaultCwd

	port := defaultPort
	if envPort := strings.TrimSpace(os.Getenv("FLUX_PC_PORT")); envPort != "" {
		if p, err := strconv.Atoi(envPort); err == nil && p > 0 {
			port = p
		}
	}

	silentMode := strings.EqualFold(os.Getenv("FLUX_NO_OPEN"), "1")
	for _, a := range os.Args[1:] {
		if a == "--silent" || a == "--no-open" {
			silentMode = true
		}
	}

	hostname, _ := os.Hostname()

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		setCors(w, r)

		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		// Friendly browser status & 1-click auto-pair page when visiting http://127.0.0.1:4789 directly
		if r.Method == http.MethodGet && (r.URL.Path == "/" || r.URL.Path == "/status") {
			pairURL := fmt.Sprintf("%s/?pc_pair=%s", fluxAppOrigin, bridgeToken)
			tools := detectInstalledTools()
			toolsText := "None detected yet (Flux AI can install via winget)"
			if len(tools) > 0 {
				toolsText = strings.Join(tools, ", ")
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			_, _ = fmt.Fprintf(w, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>FLUX AI — Local PC Bridge</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07080a;color:#eef0f4;font-family:Inter,system-ui,sans-serif;padding:20px}
.card{max-width:520px;width:100%%;background:#121316;border:1px solid #262932;border-radius:16px;padding:28px;box-shadow:0 20px 60px rgba(0,0,0,.5)}
.badge{display:inline-flex;align-items:center;gap:8px;padding:4px 10px;border-radius:99px;background:rgba(16,185,129,.14);color:#10b981;font-size:12px;font-weight:600}
.dot{width:8px;height:8px;border-radius:50%%;background:#10b981;box-shadow:0 0 8px #10b981}
h1{margin:14px 0 6px;font-size:21px}p{margin:0 0 14px;color:#9ba3b4;font-size:13.5px;line-height:1.55}
.meta{background:#0b0c0f;border:1px solid #22252e;border-radius:10px;padding:12px 14px;font-family:ui-monospace,monospace;font-size:12px;color:#cbd5e1;margin-bottom:18px;word-break:break-all}
.btn{display:inline-block;width:100%%;box-sizing:border-box;text-align:center;padding:11px 16px;border-radius:10px;background:#eef0f4;color:#07080a;font-weight:600;text-decoration:none;font-size:14px}
.btn:hover{opacity:.92}.tip{margin-top:14px;font-size:12px;color:#94a3b8;background:rgba(56,189,248,.08);border:1px solid rgba(56,189,248,.22);padding:10px 12px;border-radius:9px}</style></head>
<body><div class="card"><span class="badge"><span class="dot"></span>Local PC Bridge ONLINE</span>
<h1>FLUX AI PC Bridge v%s</h1>
<p>Your computer (<strong>%s</strong>) is ready for multi-language coding, package installs, PC control, and games.</p>
<div class="meta"><strong>Workspace:</strong> %s<br><strong>Detected Runtimes:</strong> %s<br><strong>Pair Token:</strong> %s</div>
<a class="btn" href="%s">Open FLUX AI &amp; Auto-Connect Now →</a>
<div class="tip"><strong>Using Brave Browser?</strong> Click the orange Brave Lion icon in the address bar on <code>flux-ai-ide.vercel.app</code> and toggle <strong>Shields DOWN</strong> so Brave allows localhost PC Bridge connections.</div>
</div></body></html>`, bridgeVersion, hostname, defaultCwd, toolsText, bridgeToken, pairURL)
			return
		}

		auth := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
		if auth != bridgeToken {
			sendJSON(w, http.StatusUnauthorized, map[string]any{
				"ok":    false,
				"error": "Invalid Flux PC Pairing Token. Re-open FluxPCBridge.exe to auto-pair.",
			})
			return
		}

		switch r.URL.Path {
		case "/ping":
			if r.Method != http.MethodGet {
				sendJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "GET required"})
				return
			}
			sendJSON(w, http.StatusOK, map[string]any{
				"ok":       true,
				"app":      "Flux AI PC Bridge (.exe)",
				"version":  bridgeVersion,
				"platform": runtime.GOOS,
				"hostname": hostname,
				"arch":     runtime.GOARCH,
				"cwd":      defaultCwd,
				"runtime":  "Native Binary (" + runtime.Version() + ")",
				"tools":    detectInstalledTools(),
			})

		case "/exec":
			var req struct {
				Command   string `json:"command"`
				Cwd       string `json:"cwd"`
				Shell     string `json:"shell"`
				TimeoutMs int    `json:"timeoutMs"`
			}
			if err := readJSON(r, &req); err != nil {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			if strings.TrimSpace(req.Command) == "" {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Missing command"})
				return
			}
			sendJSON(w, http.StatusOK, runShellCommand(req.Command, req.Cwd, req.Shell, req.TimeoutMs))

		case "/install":
			var req struct {
				Manager string `json:"manager"`
				Package string `json:"package"`
				Cwd     string `json:"cwd"`
				Global  bool   `json:"global"`
			}
			if err := readJSON(r, &req); err != nil {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			sendJSON(w, http.StatusOK, handleInstall(req.Manager, req.Package, req.Cwd, req.Global))

		case "/fs/list":
			var req struct {
				Dir string `json:"dir"`
			}
			_ = readJSON(r, &req)
			target := resolvePath(req.Dir)
			entries, err := os.ReadDir(target)
			if err != nil {
				sendJSON(w, http.StatusOK, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			out := make([]map[string]string, 0, len(entries))
			for i, e := range entries {
				if i >= 200 {
					break
				}
				kind := "file"
				if e.IsDir() {
					kind = "dir"
				}
				out = append(out, map[string]string{"name": e.Name(), "type": kind})
			}
			sendJSON(w, http.StatusOK, map[string]any{"ok": true, "dir": target, "entries": out})

		case "/fs/read":
			var req struct {
				Path string `json:"path"`
			}
			if err := readJSON(r, &req); err != nil {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			target := resolvePath(req.Path)
			raw, err := os.ReadFile(target)
			if err != nil {
				sendJSON(w, http.StatusOK, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			content := string(raw)
			if len(content) > 250000 {
				content = content[:250000]
			}
			sendJSON(w, http.StatusOK, map[string]any{"ok": true, "path": target, "content": content})

		case "/fs/write":
			var req struct {
				Path    string `json:"path"`
				Content string `json:"content"`
			}
			if err := readJSON(r, &req); err != nil {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			target := resolvePath(req.Path)
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				sendJSON(w, http.StatusOK, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			if err := os.WriteFile(target, []byte(req.Content), 0o644); err != nil {
				sendJSON(w, http.StatusOK, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			sendJSON(w, http.StatusOK, map[string]any{"ok": true, "path": target, "bytes": len(req.Content)})

		case "/fs/delete":
			var req struct {
				Path string `json:"path"`
			}
			if err := readJSON(r, &req); err != nil {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			target := resolvePath(req.Path)
			if err := os.RemoveAll(target); err != nil {
				sendJSON(w, http.StatusOK, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			sendJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": target})

		case "/fs/mkdir":
			var req struct {
				Path string `json:"path"`
			}
			if err := readJSON(r, &req); err != nil {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			target := resolvePath(req.Path)
			if err := os.MkdirAll(target, 0o755); err != nil {
				sendJSON(w, http.StatusOK, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			sendJSON(w, http.StatusOK, map[string]any{"ok": true, "dir": target})

		case "/open":
			var req struct {
				Target string `json:"target"`
			}
			if err := readJSON(r, &req); err != nil {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			if strings.TrimSpace(req.Target) == "" {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Missing target"})
				return
			}
			if err := openTarget(req.Target); err != nil {
				sendJSON(w, http.StatusOK, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			sendJSON(w, http.StatusOK, map[string]any{"ok": true, "opened": req.Target})

		case "/screen/capture":
			sendJSON(w, http.StatusOK, captureScreenshot())

		case "/input/mouse":
			var req struct {
				Action string `json:"action"`
				X      int    `json:"x"`
				Y      int    `json:"y"`
				Button string `json:"button"`
				Delta  int    `json:"delta"`
			}
			req.X = -1
			req.Y = -1
			if err := readJSON(r, &req); err != nil {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			sendJSON(w, http.StatusOK, performMouse(req.Action, req.X, req.Y, req.Button, req.Delta))

		case "/input/keyboard":
			var req struct {
				Action string `json:"action"`
				Keys   string `json:"keys"`
				Text   string `json:"text"`
				HoldMs int    `json:"holdMs"`
			}
			if err := readJSON(r, &req); err != nil {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			sendJSON(w, http.StatusOK, performKeyboard(req.Action, req.Keys, req.Text, req.HoldMs))

		case "/startup":
			var req struct {
				Enable bool `json:"enable"`
			}
			if err := readJSON(r, &req); err != nil {
				sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
				return
			}
			sendJSON(w, http.StatusOK, toggleWindowsStartup(req.Enable))

		default:
			sendJSON(w, http.StatusNotFound, map[string]any{"ok": false, "error": "Unknown endpoint: " + r.URL.Path})
		}
	})

	addr := fmt.Sprintf("127.0.0.1:%d", port)
	tools := detectInstalledTools()

	fmt.Println("")
	fmt.Println("  ==============================================================")
	fmt.Println("    FLUX AI — Native Local PC Bridge (.exe) v" + bridgeVersion)
	fmt.Println("  ==============================================================")
	fmt.Printf("    Status    : ONLINE (http://%s)\n", addr)
	fmt.Printf("    Computer  : %s (%s/%s)\n", hostname, runtime.GOOS, runtime.GOARCH)
	fmt.Printf("    Workspace : %s\n", defaultCwd)
	fmt.Printf("    Pair Token: %s\n", bridgeToken)
	if len(tools) > 0 {
		fmt.Printf("    Runtimes  : %s\n", strings.Join(tools, ", "))
	} else {
		fmt.Println("    Runtimes  : None detected yet (Flux AI can install via winget!)")
	}
	fmt.Println("  --------------------------------------------------------------")
	fmt.Println("    Keep this window minimized while using FLUX AI.")
	fmt.Println("    Press Ctrl+C anytime to disconnect.")
	fmt.Println("  ==============================================================")
	fmt.Println("")

	// Auto-open FLUX AI in the user's browser with the one-time pairing token
	if !silentMode && runtime.GOOS == "windows" {
		go func() {
			time.Sleep(700 * time.Millisecond)
			pairURL := fmt.Sprintf("%s/?pc_pair=%s", fluxAppOrigin, bridgeToken)
			fmt.Println("  Opening FLUX AI in your browser for automatic one-click pairing...")
			_ = openTarget(pairURL)
		}()
	}

	srv := &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: 15 * time.Second,
	}

	if err := srv.ListenAndServe(); err != nil {
		fmt.Fprintf(os.Stderr, "\n  [ERROR] Could not start Flux PC Bridge on %s: %v\n", addr, err)
		fmt.Fprintln(os.Stderr, "  (Is another copy of FluxPCBridge.exe already running?)")
		time.Sleep(5 * time.Second)
		os.Exit(1)
	}
}
