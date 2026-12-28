package main

import (
	"bytes"
	"context"
	"embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed all:web
var embeddedWebFS embed.FS

const (
	appVersion    = "3.0.0"
	cloudApiBase  = "https://flux-ai-ide.vercel.app"
	preferredPort = 4788
)

var (
	defaultCwd    string
	runningProcs  []*exec.Cmd
	runningProcsM sync.Mutex
)

func initDefaultCwd() string {
	if envCwd := strings.TrimSpace(os.Getenv("FLUX_PC_CWD")); envCwd != "" {
		_ = os.MkdirAll(envCwd, 0o755)
		return envCwd
	}
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		home = "."
	}
	projDir := filepath.Join(home, "FluxProjects")
	_ = os.MkdirAll(projDir, 0o755)
	return projDir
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

func encodePowerShell(script string) string {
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
		"-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
		"-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded)
	var outBuf, errBuf bytes.Buffer
	cmd.Stdout = &outBuf
	cmd.Stderr = &errBuf
	err := cmd.Run()
	return outBuf.String(), errBuf.String(), err
}

func ensureWindowsInstalled() {
	if runtime.GOOS != "windows" {
		return
	}
	exePath, err := os.Executable()
	if err != nil {
		return
	}
	localAppData := os.Getenv("LOCALAPPDATA")
	if localAppData == "" {
		return
	}
	installDir := filepath.Join(localAppData, "Programs", "FluxAI")
	installedExe := filepath.Join(installDir, "FluxAI.exe")
	_ = os.MkdirAll(installDir, 0o755)

	// Copy ourselves into %LOCALAPPDATA%\Programs\FluxAI\FluxAI.exe if launched elsewhere (e.g. Downloads)
	if !strings.EqualFold(filepath.Clean(exePath), filepath.Clean(installedExe)) {
		if src, err := os.ReadFile(exePath); err == nil {
			_ = os.WriteFile(installedExe, src, 0o755)
		}
	}

	targetForShortcut := installedExe
	if _, err := os.Stat(installedExe); err != nil {
		targetForShortcut = exePath
	}

	safeTarget := strings.ReplaceAll(targetForShortcut, `'`, `''`)
	safeDir := strings.ReplaceAll(filepath.Dir(targetForShortcut), `'`, `''`)
	ps := fmt.Sprintf(`
$ws = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
foreach ($dir in @($desktop, $startMenu)) {
  if (Test-Path $dir) {
    $lnkPath = Join-Path $dir 'FLUX AI.lnk'
    if (-not (Test-Path $lnkPath)) {
      $lnk = $ws.CreateShortcut($lnkPath)
      $lnk.TargetPath = '%s'
      $lnk.WorkingDirectory = '%s'
      $lnk.Description = 'FLUX AI — Autonomous Coding, Media & Desktop Studio'
      $lnk.Save()
    }
  }
}
`, safeTarget, safeDir)
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	_, _, _ = runPowerShell(ctx, ps)
}

func findAppWindowBrowser() string {
	if runtime.GOOS != "windows" {
		return ""
	}
	pf := os.Getenv("ProgramFiles")
	pf86 := os.Getenv("ProgramFiles(x86)")
	local := os.Getenv("LOCALAPPDATA")

	candidates := []string{
		filepath.Join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
		filepath.Join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
		filepath.Join(pf, "Google", "Chrome", "Application", "chrome.exe"),
		filepath.Join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
		filepath.Join(local, "Google", "Chrome", "Application", "chrome.exe"),
		filepath.Join(pf, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
		filepath.Join(local, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
	}
	for _, c := range candidates {
		if c != "" {
			if _, err := os.Stat(c); err == nil {
				return c
			}
		}
	}
	for _, name := range []string{"msedge.exe", "chrome.exe", "brave.exe"} {
		if p, err := exec.LookPath(name); err == nil {
			return p
		}
	}
	return ""
}

func launchStandaloneAppWindow(appURL string) *exec.Cmd {
	browserExe := findAppWindowBrowser()
	if browserExe == "" {
		// Last-resort fallback
		_ = exec.Command("cmd.exe", "/C", "start", "", appURL).Start()
		return nil
	}

	profileDir := filepath.Join(os.Getenv("LOCALAPPDATA"), "FluxAI", "AppWindowProfile")
	_ = os.MkdirAll(profileDir, 0o755)

	args := []string{
		"--app=" + appURL,
		"--user-data-dir=" + profileDir,
		"--window-size=1440,900",
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-features=msEdgeSidebarV2",
	}
	cmd := exec.Command(browserExe, args...)
	if err := cmd.Start(); err != nil {
		_ = exec.Command("cmd.exe", "/C", "start", "", appURL).Start()
		return nil
	}
	return cmd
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
				"-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
				"-ExecutionPolicy", "Bypass", "-Command", command)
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

func startBackgroundServer(command, cwd string, port int) map[string]any {
	workDir := resolvePath(cwd)
	_ = os.MkdirAll(workDir, 0o755)

	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		cmd = exec.Command("cmd.exe", "/C", command)
	} else {
		sh := "bash"
		if _, err := exec.LookPath("bash"); err != nil {
			sh = "sh"
		}
		cmd = exec.Command(sh, "-lc", command)
	}
	cmd.Dir = workDir

	if err := cmd.Start(); err != nil {
		return map[string]any{"ok": false, "error": err.Error(), "cwd": workDir}
	}

	runningProcsM.Lock()
	runningProcs = append(runningProcs, cmd)
	runningProcsM.Unlock()

	liveURL := ""
	if port > 0 {
		liveURL = fmt.Sprintf("http://127.0.0.1:%d", port)
		// Brief wait for server to bind
		time.Sleep(1200 * time.Millisecond)
	}

	return map[string]any{
		"ok":   true,
		"pid":  cmd.Process.Pid,
		"cwd":  workDir,
		"port": port,
		"url":  liveURL,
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

func pickNativeWindowsFolder() map[string]any {
	if runtime.GOOS != "windows" {
		return map[string]any{"ok": true, "path": defaultCwd}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()
	safeInit := strings.ReplaceAll(defaultCwd, `'`, `''`)
	ps := fmt.Sprintf(`
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = 'Select a project folder for FLUX AI'
$dlg.SelectedPath = '%s'
$dlg.ShowNewFolderButton = $true
$top = New-Object System.Windows.Forms.Form
$top.TopMost = $true
if ($dlg.ShowDialog($top) -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dlg.SelectedPath
}
$top.Dispose()
`, safeInit)
	stdout, stderr, err := runPowerShell(ctx, ps)
	if err != nil {
		return map[string]any{"ok": false, "error": strings.TrimSpace(stderr + " " + err.Error())}
	}
	picked := strings.TrimSpace(stdout)
	if picked == "" {
		return map[string]any{"ok": false, "cancelled": true}
	}
	defaultCwd = picked
	return map[string]any{"ok": true, "path": picked}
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

	return map[string]any{"ok": false, "error": "Desktop screenshot capture runs natively on Windows"}
}

func performMouse(action string, x, y int, button string, delta int) map[string]any {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if button == "" {
		button = "left"
	}
	if runtime.GOOS != "windows" {
		return map[string]any{"ok": false, "error": "Mouse control requires Windows"}
	}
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
	if runtime.GOOS != "windows" {
		return map[string]any{"ok": false, "error": "Keyboard control requires Windows"}
	}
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
		ps := `$p = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\FluxAI.lnk'; if (Test-Path $p) { Remove-Item $p -Force }`
		_, stderr, err := runPowerShell(ctx, ps)
		if err != nil {
			return map[string]any{"ok": false, "error": strings.TrimSpace(stderr + " " + err.Error())}
		}
		return map[string]any{"ok": true, "enabled": false}
	}
	safeExe := strings.ReplaceAll(exePath, `'`, `''`)
	ps := fmt.Sprintf(`
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut((Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\FluxAI.lnk'))
$lnk.TargetPath = '%s'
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

func buildCloudReverseProxy() *httputil.ReverseProxy {
	targetURL, _ := url.Parse(cloudApiBase)
	proxy := httputil.NewSingleHostReverseProxy(targetURL)
	proxy.FlushInterval = 25 * time.Millisecond // Smooth SSE token streaming!
	origDirector := proxy.Director
	proxy.Director = func(req *http.Request) {
		origDirector(req)
		req.Host = targetURL.Host
	}
	return proxy
}

func findWindowsCsc() string {
	candidates := []string{
		`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`,
		`C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe`,
	}
	for _, c := range candidates {
		if _, err := os.Stat(c); err == nil {
			return c
		}
	}
	if p, err := exec.LookPath("csc.exe"); err == nil {
		return p
	}
	return ""
}

func buildNativeExe(filename, content, outputName, cwd string) map[string]any {
	workDir := resolvePath(cwd)
	_ = os.MkdirAll(workDir, 0o755)
	cleanName := strings.TrimSpace(filename)
	if cleanName == "" {
		return map[string]any{"ok": false, "error": "filename is required"}
	}
	srcPath := filepath.Join(workDir, cleanName)
	if content != "" {
		_ = os.MkdirAll(filepath.Dir(srcPath), 0o755)
		if err := os.WriteFile(srcPath, []byte(content), 0o644); err != nil {
			return map[string]any{"ok": false, "error": err.Error()}
		}
	}
	ext := strings.ToLower(filepath.Ext(cleanName))
	base := strings.TrimSuffix(filepath.Base(cleanName), ext)
	outFile := strings.TrimSpace(outputName)
	if outFile == "" {
		outFile = base + ".exe"
	}
	if !strings.HasSuffix(strings.ToLower(outFile), ".exe") && runtime.GOOS == "windows" {
		outFile += ".exe"
	}
	exePath := filepath.Join(workDir, outFile)

	ctx, cancel := context.WithTimeout(context.Background(), 180*time.Second)
	defer cancel()

	var cmd *exec.Cmd
	var compilerUsed string

	switch ext {
	case ".go":
		compilerUsed = "go build"
		cmd = exec.CommandContext(ctx, "go", "build", "-o", exePath, srcPath)
	case ".cpp", ".cc", ".cxx":
		if _, err := exec.LookPath("g++"); err == nil {
			compilerUsed = "g++"
			cmd = exec.CommandContext(ctx, "g++", "-std=c++20", "-O2", srcPath, "-o", exePath)
		} else if _, err := exec.LookPath("clang++"); err == nil {
			compilerUsed = "clang++"
			cmd = exec.CommandContext(ctx, "clang++", "-std=c++20", "-O2", srcPath, "-o", exePath)
		} else {
			return map[string]any{"ok": false, "cwd": workDir, "error": "C++ compiler (g++/clang++) not found. Ask Flux to install MinGW-w64 via winget!"}
		}
	case ".c":
		if _, err := exec.LookPath("gcc"); err == nil {
			compilerUsed = "gcc"
			cmd = exec.CommandContext(ctx, "gcc", "-O2", srcPath, "-o", exePath)
		} else {
			return map[string]any{"ok": false, "cwd": workDir, "error": "C compiler (gcc) not found. Ask Flux to install MinGW-w64 via winget!"}
		}
	case ".rs":
		compilerUsed = "rustc"
		cmd = exec.CommandContext(ctx, "rustc", "-O", srcPath, "-o", exePath)
	case ".py":
		if _, err := exec.LookPath("pyinstaller"); err == nil {
			compilerUsed = "pyinstaller"
			cmd = exec.CommandContext(ctx, "pyinstaller", "--onefile", "--distpath", workDir, "--name", strings.TrimSuffix(outFile, ".exe"), srcPath)
		} else {
			compilerUsed = "python -m PyInstaller"
			cmd = exec.CommandContext(ctx, "python", "-m", "PyInstaller", "--onefile", "--distpath", workDir, "--name", strings.TrimSuffix(outFile, ".exe"), srcPath)
		}
	case ".cs":
		csc := findWindowsCsc()
		if csc == "" {
			return map[string]any{"ok": false, "cwd": workDir, "error": "C# compiler (csc.exe) not found."}
		}
		compilerUsed = csc
		cmd = exec.CommandContext(ctx, csc, "/nologo", "/optimize+", "/out:"+exePath, srcPath)
	case ".html", ".htm":
		// Wrap HTML into a native standalone Windows .exe using built-in Windows .NET csc.exe!
		csc := findWindowsCsc()
		if csc == "" {
			return map[string]any{"ok": false, "cwd": workDir, "error": "Windows .NET csc.exe not found on this OS."}
		}
		wrapperCs := filepath.Join(workDir, base+"_launcher.cs")
		csCode := fmt.Sprintf(`using System;
using System.Diagnostics;
using System.IO;
class FluxAppLauncher {
  static void Main() {
    string dir = AppDomain.CurrentDomain.BaseDirectory;
    string html = Path.Combine(dir, %q);
    string uri = new Uri(html).AbsoluteUri;
    string[] browsers = new string[] {
      @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
      @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
      @"C:\Program Files\Google\Chrome\Application\chrome.exe"
    };
    foreach (string b in browsers) {
      if (File.Exists(b)) {
        Process.Start(b, "--app=\"" + uri + "\" --window-size=1280,820");
        return;
      }
    }
    Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true });
  }
}
`, filepath.Base(srcPath))
		_ = os.WriteFile(wrapperCs, []byte(csCode), 0o644)
		compilerUsed = "Windows .NET csc.exe"
		cmd = exec.CommandContext(ctx, csc, "/nologo", "/target:winexe", "/out:"+exePath, wrapperCs)
	default:
		return map[string]any{"ok": false, "cwd": workDir, "error": fmt.Sprintf("Unsupported .exe build extension: %s (use .go, .cpp, .c, .py, .rs, .cs, or .html)", ext)}
	}

	cmd.Dir = workDir
	var outBuf, errBuf bytes.Buffer
	cmd.Stdout = &outBuf
	cmd.Stderr = &errBuf
	err := cmd.Run()
	exitCode := 0
	if err != nil {
		exitCode = 1
		if ee, ok := err.(*exec.ExitError); ok {
			exitCode = ee.ExitCode()
		}
	}
	stdout := strings.TrimSpace(outBuf.String())
	stderr := strings.TrimSpace(errBuf.String())
	if err == nil {
		if stdout != "" {
			stdout += "\n"
		}
		stdout += fmt.Sprintf("✓ Built native executable: %s (via %s)", exePath, compilerUsed)
	}
	return map[string]any{
		"ok":       err == nil,
		"exitCode": exitCode,
		"cwd":      workDir,
		"exePath":  exePath,
		"compiler": compilerUsed,
		"stdout":   stdout,
		"stderr":   stderr,
		"error": func() string {
			if err != nil {
				return err.Error()
			}
			return ""
		}(),
	}
}

func cleanupChildren() {
	runningProcsM.Lock()
	defer runningProcsM.Unlock()
	for _, cmd := range runningProcs {
		if cmd != nil && cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
	}
}

func main() {
	defaultCwd = initDefaultCwd()
	hostname, _ := os.Hostname()

	headless := strings.EqualFold(os.Getenv("FLUX_HEADLESS"), "1")
	for _, arg := range os.Args[1:] {
		if arg == "--headless" {
			headless = true
		}
	}

	if !headless {
		go ensureWindowsInstalled()
	}

	// Listen on preferredPort or fall back to any available localhost port
	port := preferredPort
	if envPort := strings.TrimSpace(os.Getenv("FLUX_DESKTOP_PORT")); envPort != "" {
		if p, err := strconv.Atoi(envPort); err == nil && p > 0 {
			port = p
		}
	}
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		ln, err = net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			os.Exit(1)
		}
	}
	actualAddr := ln.Addr().String()
	appURL := "http://" + actualAddr

	webSubFS, err := fs.Sub(embeddedWebFS, "web")
	if err != nil {
		os.Exit(1)
	}
	fileServer := http.FileServer(http.FS(webSubFS))
	cloudProxy := buildCloudReverseProxy()

	mux := http.NewServeMux()

	// Same-Origin Native PC Engine (/api/pc/*) — zero CORS, zero pairing tokens!
	mux.HandleFunc("/api/pc/ping", func(w http.ResponseWriter, r *http.Request) {
		sendJSON(w, http.StatusOK, map[string]any{
			"ok":         true,
			"desktopApp": true,
			"app":        "FLUX AI Desktop App",
			"version":    appVersion,
			"platform":   runtime.GOOS,
			"hostname":   hostname,
			"arch":       runtime.GOARCH,
			"cwd":        defaultCwd,
			"runtime":    "Native Desktop (" + runtime.Version() + ")",
			"tools":      detectInstalledTools(),
		})
	})

	mux.HandleFunc("/api/pc/pick-folder", func(w http.ResponseWriter, r *http.Request) {
		sendJSON(w, http.StatusOK, pickNativeWindowsFolder())
	})

	mux.HandleFunc("/api/pc/exec", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Command   string `json:"command"`
			Cwd       string `json:"cwd"`
			Shell     string `json:"shell"`
			TimeoutMs int    `json:"timeoutMs"`
		}
		if err := readJSON(r, &req); err != nil || strings.TrimSpace(req.Command) == "" {
			sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Missing command"})
			return
		}
		sendJSON(w, http.StatusOK, runShellCommand(req.Command, req.Cwd, req.Shell, req.TimeoutMs))
	})

	mux.HandleFunc("/api/pc/start-server", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Command string `json:"command"`
			Cwd     string `json:"cwd"`
			Port    int    `json:"port"`
		}
		if err := readJSON(r, &req); err != nil || strings.TrimSpace(req.Command) == "" {
			sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Missing command"})
			return
		}
		sendJSON(w, http.StatusOK, startBackgroundServer(req.Command, req.Cwd, req.Port))
	})

	mux.HandleFunc("/api/pc/install", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Manager string `json:"manager"`
			Package string `json:"package"`
			Cwd     string `json:"cwd"`
			Global  bool   `json:"global"`
		}
		if err := readJSON(r, &req); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Invalid JSON"})
			return
		}
		sendJSON(w, http.StatusOK, handleInstall(req.Manager, req.Package, req.Cwd, req.Global))
	})

	mux.HandleFunc("/api/pc/fs/list", func(w http.ResponseWriter, r *http.Request) {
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
	})

	mux.HandleFunc("/api/pc/fs/read", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Path string `json:"path"`
		}
		if err := readJSON(r, &req); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Invalid JSON"})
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
	})

	mux.HandleFunc("/api/pc/fs/write", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Path    string `json:"path"`
			Content string `json:"content"`
		}
		if err := readJSON(r, &req); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Invalid JSON"})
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
	})

	mux.HandleFunc("/api/pc/fs/delete", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Path string `json:"path"`
		}
		if err := readJSON(r, &req); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Invalid JSON"})
			return
		}
		target := resolvePath(req.Path)
		if err := os.RemoveAll(target); err != nil {
			sendJSON(w, http.StatusOK, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		sendJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": target})
	})

	mux.HandleFunc("/api/pc/open", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Target string `json:"target"`
		}
		if err := readJSON(r, &req); err != nil || strings.TrimSpace(req.Target) == "" {
			sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Missing target"})
			return
		}
		if err := openTarget(req.Target); err != nil {
			sendJSON(w, http.StatusOK, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		sendJSON(w, http.StatusOK, map[string]any{"ok": true, "opened": req.Target})
	})

	mux.HandleFunc("/api/pc/screen/capture", func(w http.ResponseWriter, r *http.Request) {
		sendJSON(w, http.StatusOK, captureScreenshot())
	})

	mux.HandleFunc("/api/pc/input/mouse", func(w http.ResponseWriter, r *http.Request) {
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
			sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Invalid JSON"})
			return
		}
		sendJSON(w, http.StatusOK, performMouse(req.Action, req.X, req.Y, req.Button, req.Delta))
	})

	mux.HandleFunc("/api/pc/input/keyboard", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Action string `json:"action"`
			Keys   string `json:"keys"`
			Text   string `json:"text"`
			HoldMs int    `json:"holdMs"`
		}
		if err := readJSON(r, &req); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Invalid JSON"})
			return
		}
		sendJSON(w, http.StatusOK, performKeyboard(req.Action, req.Keys, req.Text, req.HoldMs))
	})

	mux.HandleFunc("/api/pc/startup", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Enable bool `json:"enable"`
		}
		if err := readJSON(r, &req); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Invalid JSON"})
			return
		}
		sendJSON(w, http.StatusOK, toggleWindowsStartup(req.Enable))
	})

	mux.HandleFunc("/api/pc/build-exe", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Filename   string `json:"filename"`
			Content    string `json:"content"`
			OutputName string `json:"outputName"`
			Cwd        string `json:"cwd"`
		}
		if err := readJSON(r, &req); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Invalid JSON"})
			return
		}
		sendJSON(w, http.StatusOK, buildNativeExe(req.Filename, req.Content, req.OutputName, req.Cwd))
	})

	// Cloud Gemini / Media / Status / Integrations API proxy (SSE-streaming safe!)
	mux.Handle("/api/", cloudProxy)

	// Embedded FLUX AI Web Frontend (supports /admin SPA route!)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		clean := strings.TrimRight(r.URL.Path, "/")
		if clean == "" || clean == "/admin" {
			data, err := fs.ReadFile(webSubFS, "index.html")
			if err == nil {
				w.Header().Set("Content-Type", "text/html; charset=utf-8")
				_, _ = w.Write(data)
				return
			}
		}
		fileServer.ServeHTTP(w, r)
	})

	srv := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 15 * time.Second,
	}

	if headless {
		fmt.Printf("FLUX AI Desktop Backend listening at %s\n", appURL)
		_ = srv.Serve(ln)
		return
	}

	go func() {
		_ = srv.Serve(ln)
	}()

	// Launch standalone native desktop app window (no browser tabs, no URL bar!)
	appCmd := launchStandaloneAppWindow(appURL)
	if appCmd != nil {
		_ = appCmd.Wait()
		cleanupChildren()
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
		return
	}

	// Fallback if wait handle wasn't available: stay alive until closed
	select {}
}
