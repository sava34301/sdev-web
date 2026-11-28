export function buildStandaloneHtmlApp(code: string, origin = 'https://web.sdev.codes'): string {
  const safeOrigin = origin.replace(/\/+$/, '');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>sdev Standalone App</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Geist', system-ui, -apple-system, sans-serif; background: #0e100f; color: #f1f1ec; min-height: 100vh; display: flex; flex-direction: column; }
    .header { padding: 0.85rem 1.5rem; border-bottom: 1px solid #242927; background: #131615; display: flex; justify-content: space-between; align-items: center; }
    .brand { display: flex; align-items: center; gap: 0.6rem; font-weight: 700; letter-spacing: -0.02em; font-size: 1rem; }
    .dot { width: 10px; height: 10px; border-radius: 99px; background: #c8ff29; display: inline-block; }
    .run-btn { background: #c8ff29; color: #12151a; border: none; padding: 0.45rem 1.15rem; border-radius: 999px; cursor: pointer; font-size: 0.8125rem; font-weight: 600; }
    .run-btn:hover { opacity: 0.92; }
    .main { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; padding: 1.25rem 1.5rem; flex: 1; }
    .panel { background: #131615; border: 1px solid #242927; border-radius: 0.75rem; overflow: hidden; display: flex; flex-direction: column; }
    .panel-header { padding: 0.6rem 1rem; background: #181c1b; border-bottom: 1px solid #242927; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.14em; color: #9ea39b; font-family: ui-monospace, 'SF Mono', Consolas, monospace; }
    .editor { flex: 1; min-height: 320px; padding: 1rem; font-family: ui-monospace, 'SF Mono', Consolas, monospace; font-size: 0.85rem; line-height: 1.6; background: transparent; color: #f1f1ec; border: none; resize: none; width: 100%; outline: none; }
    .output { padding: 1rem; font-family: ui-monospace, 'SF Mono', Consolas, monospace; font-size: 0.85rem; line-height: 1.6; flex: 1; overflow-y: auto; }
    .output-line { margin-bottom: 0.25rem; color: #d8f8e8; white-space: pre-wrap; }
    .error { color: #f87171; white-space: pre-wrap; }
    canvas { max-width: 100%; height: auto; display: block; margin: 1rem auto; border-radius: 0.5rem; border: 1px solid #242927; }
    @media (max-width: 768px) { .main { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand"><span class="dot"></span> sdev Standalone</div>
    <button class="run-btn" onclick="runCode()">▶ Run Program</button>
  </div>
  <div class="main">
    <div class="panel">
      <div class="panel-header">Source (.sdev)</div>
      <textarea id="editor" class="editor" spellcheck="false">${code.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</textarea>
    </div>
    <div class="panel">
      <div class="panel-header">Output &amp; Canvas</div>
      <div id="output" class="output"></div>
      <canvas id="canvas" width="400" height="400" style="display:none;"></canvas>
    </div>
  </div>
  <script src="${safeOrigin}/sdev-interpreter.js" onerror="var s=document.createElement('script');s.src='sdev-interpreter.js';document.body.appendChild(s);"></script>
  <script>
    function runCode() {
      const code = document.getElementById('editor').value;
      const outputEl = document.getElementById('output');
      const canvas = document.getElementById('canvas');
      outputEl.innerHTML = '';
      canvas.style.display = 'none';
      if (typeof sdev === 'undefined') {
        const div = document.createElement('div');
        div.className = 'error';
        div.textContent = 'Interpreter runtime still loading or offline. Place sdev-interpreter.js next to this HTML file for offline execution.';
        outputEl.appendChild(div);
        return;
      }
      try {
        const result = sdev.execute(code, canvas);
        (result.output || []).forEach(line => {
          const div = document.createElement('div');
          div.className = 'output-line';
          div.textContent = line;
          outputEl.appendChild(div);
        });
        if (result.hasGraphics) {
          canvas.style.display = 'block';
        }
        if (result.error) {
          const div = document.createElement('div');
          div.className = 'error';
          div.textContent = '✗ ' + result.error;
          outputEl.appendChild(div);
        }
      } catch (e) {
        const div = document.createElement('div');
        div.className = 'error';
        div.textContent = '✗ ' + e.message;
        outputEl.appendChild(div);
      }
    }
    window.addEventListener('load', runCode);
  </script>
</body>
</html>`;
}

export function buildWindowsInstallerBat(origin = 'https://web.sdev.codes'): string {
  const batchScript = `@echo off
setlocal EnableDelayedExpansion
title sdev Language Installer v2.0
color 0B
mode con: cols=86 lines=34

echo.
echo  ============================================================================
echo                     sdev Programming Language - Windows Installer
echo                            v2.0  (with built-in translator)
echo  ============================================================================
echo.
echo   This will install:
echo     - sdev Python interpreter  (25-language built-in translator)
echo     - sdev JavaScript interpreter (Node + browser, same translator)
echo     - sdev CLI wrappers: sdev, sdev-py, sdev-js, sdev-repl, sdev-translate
echo     - .sdev file association  ^(double-click to run^)
echo     - Multilingual example programs ^(EN / BG / ES / FR / RU / ZH^)
echo     - Offline documentation + The sdev Book
echo     - User PATH entry for C:\\sdev\\bin
echo.
echo   Install location: C:\\sdev
echo.
pause

set "ROOT=C:\\sdev"
set "BIN=%ROOT%\\bin"
set "DOCS=%ROOT%\\docs"
set "EXAMPLES=%ROOT%\\examples"
set "BASEURL=${origin}"

echo.
echo  [1/8] Creating directory layout...
if not exist "%ROOT%"     mkdir "%ROOT%"
if not exist "%BIN%"      mkdir "%BIN%"
if not exist "%DOCS%"     mkdir "%DOCS%"
if not exist "%EXAMPLES%" mkdir "%EXAMPLES%"

echo  [2/8] Detecting runtimes...
set HAS_PY=0
set HAS_NODE=0
where python  >nul 2>nul && set HAS_PY=1
where python3 >nul 2>nul && set HAS_PY=1
where node    >nul 2>nul && set HAS_NODE=1
if "!HAS_PY!"=="1"   echo         Python detected.
if "!HAS_NODE!"=="1" echo         Node.js detected.
if "!HAS_PY!"=="0" if "!HAS_NODE!"=="0" (
  echo.
  echo   WARNING: neither Python nor Node.js was found on PATH.
  echo            Install one of:
  echo              - Python 3.10+   https://www.python.org/downloads/
  echo              - Node.js 18+    https://nodejs.org/
  echo            then re-run this installer. ^(Continuing anyway.^)
  echo.
  pause
)

echo  [3/8] Downloading interpreters from %BASEURL% ...
set "DL=curl.exe"
where curl.exe >nul 2>nul || set "DL="
if defined DL (
  call :fetch "%BASEURL%/sdev-interpreter.py" "%BIN%\\sdev-interpreter.py" python || goto :dl_fail
  call :fetch "%BASEURL%/sdev-interpreter.js" "%BIN%\\sdev-interpreter.js" js     || goto :dl_fail
) else (
  call :psfetch "%BASEURL%/sdev-interpreter.py" "%BIN%\\sdev-interpreter.py" python || goto :dl_fail
  call :psfetch "%BASEURL%/sdev-interpreter.js" "%BIN%\\sdev-interpreter.js" js     || goto :dl_fail
)
goto :dl_ok
:dl_fail
echo.
echo   ERROR: download failed or returned HTML instead of source.
echo          Check your internet connection and that %BASEURL% is reachable, then retry.
pause & exit /b 1
:dl_ok

echo  [4/8] Downloading offline documentation + book...
if defined DL (
  call :fetch   "%BASEURL%/documentation/02-language/v1-reference.md"    "%DOCS%\\v1-reference.md"         text
  call :fetch   "%BASEURL%/documentation/07-domains/leaflet-and-gis.md"   "%DOCS%\\leaflet-and-gis.md"      text
  call :fetchopt "%BASEURL%/sdev-book-en.pdf"             "%DOCS%\\sdev-book-en.pdf"              pdf
  call :fetchopt "%BASEURL%/sdev-book-bg.pdf"             "%DOCS%\\sdev-book-bg.pdf"              pdf
) else (
  call :psfetch  "%BASEURL%/documentation/02-language/v1-reference.md"    "%DOCS%\\v1-reference.md"         text
  call :psfetch  "%BASEURL%/documentation/07-domains/leaflet-and-gis.md"   "%DOCS%\\leaflet-and-gis.md"      text
  call :psfetch  "%BASEURL%/sdev-book-en.pdf"              "%DOCS%\\sdev-book-en.pdf"              pdf
  call :psfetch  "%BASEURL%/sdev-book-bg.pdf"              "%DOCS%\\sdev-book-bg.pdf"              pdf
)

echo  [5/8] Writing multilingual examples...

> "%EXAMPLES%\\hello.sdev"  echo // English - classic hello world
>> "%EXAMPLES%\\hello.sdev" echo forge name be "world"
>> "%EXAMPLES%\\hello.sdev" echo speak("Hello, " + name + "!")

> "%EXAMPLES%\\hello.bg.sdev"  echo // Bulgarian - built-in translator demo
>> "%EXAMPLES%\\hello.bg.sdev" echo създай радиус be 5
>> "%EXAMPLES%\\hello.bg.sdev" echo създай площ be радиус * радиус * 3.14159
>> "%EXAMPLES%\\hello.bg.sdev" echo speak(площ)

> "%EXAMPLES%\\hello.es.sdev"  echo // Spanish
>> "%EXAMPLES%\\hello.es.sdev" echo forjar nombre ser "mundo"
>> "%EXAMPLES%\\hello.es.sdev" echo hablar("Hola, " + nombre + "!")

> "%EXAMPLES%\\hello.fr.sdev"  echo // French
>> "%EXAMPLES%\\hello.fr.sdev" echo forger nom etre "monde"
>> "%EXAMPLES%\\hello.fr.sdev" echo parler("Bonjour, " + nom + "!")

> "%EXAMPLES%\\fizzbuzz.sdev"  echo // Classic FizzBuzz
>> "%EXAMPLES%\\fizzbuzz.sdev" echo iterate i within range(1, 16) ::
>> "%EXAMPLES%\\fizzbuzz.sdev" echo   ponder i %% 15 equals 0 :: speak("FizzBuzz") ;;
>> "%EXAMPLES%\\fizzbuzz.sdev" echo   otherwise ponder i %% 3 equals 0 :: speak("Fizz") ;;
>> "%EXAMPLES%\\fizzbuzz.sdev" echo   otherwise ponder i %% 5 equals 0 :: speak("Buzz") ;;
>> "%EXAMPLES%\\fizzbuzz.sdev" echo   otherwise :: speak(i) ;;
>> "%EXAMPLES%\\fizzbuzz.sdev" echo ;;

echo  [6/8] Creating CLI wrappers in %BIN% ...

> "%BIN%\\sdev.bat" echo @echo off
>> "%BIN%\\sdev.bat" echo rem Universal launcher - prefers Python, falls back to Node.
>> "%BIN%\\sdev.bat" echo where python  ^>nul 2^>nul ^&^& ^(python  "%%~dp0sdev-interpreter.py" %%* ^& exit /b ^)
>> "%BIN%\\sdev.bat" echo where python3 ^>nul 2^>nul ^&^& ^(python3 "%%~dp0sdev-interpreter.py" %%* ^& exit /b ^)
>> "%BIN%\\sdev.bat" echo where node    ^>nul 2^>nul ^&^& ^(node    "%%~dp0sdev-interpreter.js" %%* ^& exit /b ^)
>> "%BIN%\\sdev.bat" echo echo No Python or Node.js found on PATH. ^& exit /b 1

> "%BIN%\\sdev-py.bat"        echo @echo off
>> "%BIN%\\sdev-py.bat"       echo python "%%~dp0sdev-interpreter.py" %%*

> "%BIN%\\sdev-js.bat"        echo @echo off
>> "%BIN%\\sdev-js.bat"       echo node "%%~dp0sdev-interpreter.js" %%*

> "%BIN%\\sdev-repl.bat"      echo @echo off
>> "%BIN%\\sdev-repl.bat"     echo python "%%~dp0sdev-interpreter.py"

> "%BIN%\\sdev-translate.bat" echo @echo off
>> "%BIN%\\sdev-translate.bat" echo rem Translate any-language sdev file to canonical English sdev.
>> "%BIN%\\sdev-translate.bat" echo rem   Usage:  sdev-translate myfile.sdev [--lang Bulgarian]
>> "%BIN%\\sdev-translate.bat" echo python "%%~dp0sdev-interpreter.py" --translate-only %%*

> "%BIN%\\sdev-languages.bat" echo @echo off
>> "%BIN%\\sdev-languages.bat" echo python "%%~dp0sdev-interpreter.py" --languages

echo  [7/8] Registering .sdev file association + adding to PATH...
assoc .sdev=sdev.SourceFile         >nul 2>nul
ftype sdev.SourceFile="%BIN%\\sdev.bat" "%%1" %%* >nul 2>nul

rem Append C:\\sdev\\bin to user PATH (idempotent)
for /f "tokens=2*" %%A in ('reg query "HKCU\\Environment" /v PATH 2^>nul ^| findstr /i "PATH"') do set "USERPATH=%%B"
echo !USERPATH! | findstr /i /c:"%BIN%" >nul
if errorlevel 1 (
  setx PATH "!USERPATH!;%BIN%" >nul
  echo         Added %BIN% to user PATH. ^(Open a new terminal to use 'sdev'.^)
) else (
  echo         %BIN% already on PATH.
)

echo  [8/8] Optional: install VS Code extension if 'code' is on PATH...
where code >nul 2>nul && (
  powershell -NoProfile -Command ^
    "[Net.ServicePointManager]::SecurityProtocol='Tls12';" ^
    "try { Invoke-WebRequest -Uri '%BASEURL%/downloads/sdev-language.vsix' -OutFile '%ROOT%\\sdev-language.vsix'; code --install-extension '%ROOT%\\sdev-language.vsix' } catch { Write-Host 'VS Code extension install skipped.' }"
)

echo.
echo  ============================================================================
echo                              INSTALLATION COMPLETE
echo  ============================================================================
echo.
echo   Try it now ^(open a NEW terminal first so PATH is refreshed^):
echo.
echo     sdev %EXAMPLES%\\hello.sdev
echo     sdev %EXAMPLES%\\hello.bg.sdev        ^<- runs Bulgarian source via translator
echo     sdev-repl                              ^<- interactive REPL
echo     sdev-translate %EXAMPLES%\\hello.bg.sdev  ^<- show translated English sdev
echo     sdev-languages                         ^<- list all 25 supported languages
echo.
echo   Docs:           %DOCS%\\v1-reference.md
echo   Leaflet/GIS:    %DOCS%\\leaflet-and-gis.md
echo   Online:         %BASEURL%/docs
echo.
echo  Press any key to open the sdev folder...
pause >nul
explorer "%ROOT%"
endlocal
exit /b 0

rem ---------------------------------------------------------------------------
rem :fetch  URL  OUTFILE  KIND   -- download with curl, verify content
rem :psfetch URL OUTFILE  KIND   -- same, but via PowerShell fallback
rem :fetchopt URL OUTFILE KIND   -- optional: warn but do not fail
rem ---------------------------------------------------------------------------
:fetch
echo         GET %~1
if exist "%~2" del /q "%~2" >nul 2>nul
curl.exe -fSL --retry 3 --retry-delay 1 -A "sdev-installer/2.0" -o "%~2" "%~1"
if errorlevel 1 ( echo         FAILED: %~1 & exit /b 1 )
call :verify "%~2" "%~3" || exit /b 1
exit /b 0

:psfetch
echo         GET %~1  ^(powershell^)
if exist "%~2" del /q "%~2" >nul 2>nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; try { Invoke-WebRequest -UseBasicParsing -Uri '%~1' -OutFile '%~2' -Headers @{ 'User-Agent'='sdev-installer/2.0' } } catch { exit 1 }"
if errorlevel 1 ( echo         FAILED: %~1 & exit /b 1 )
call :verify "%~2" "%~3" || exit /b 1
exit /b 0

:fetchopt
if defined DL (
  curl.exe -fSL --retry 2 -A "sdev-installer/2.0" -o "%~2" "%~1" 2>nul
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; try { Invoke-WebRequest -UseBasicParsing -Uri '%~1' -OutFile '%~2' } catch { exit 0 }" >nul 2>nul
)
if not exist "%~2" exit /b 0
call :verify "%~2" "%~3" >nul 2>nul || ( del /q "%~2" >nul 2>nul & echo         skipped optional %~nx2 )
exit /b 0

:verify
for %%S in ("%~1") do set "SZ=%%~zS"
if "%SZ%"=="" ( echo         empty file %~nx1 & exit /b 1 )
if %SZ% LSS 256 ( echo         too small: %~nx1 ^(%SZ% bytes^) & exit /b 1 )
findstr /b /c:"<!DOCTYPE" /c:"<!doctype" /c:"<html" "%~1" >nul 2>nul && ( echo         server returned HTML instead of source for %~nx1 & exit /b 1 )
exit /b 0
`;
  return batchScript.replace(/\r?\n/g, '\r\n');
}
