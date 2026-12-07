@echo off
rem Installer-owned shim for the eversis-collections MCP server in vendored Claude Code on Windows.
rem The .mcp.json entry starts this file through cmd so the server runs in Git Bash.
rem A plain "bash" on the Windows PATH is often the WSL relay, which runs the default
rem WSL distro instead of Git Bash, so this file never calls it.
rem Lookup order, first existing file wins:
rem   CLAUDE_CODE_GIT_BASH_PATH, ProgramFiles\Git\bin, ProgramFiles\Git\usr\bin,
rem   ProgramFiles(x86)\Git\bin, LOCALAPPDATA\Programs\Git\bin, then the Git folder of git.exe on PATH.
rem The arguments are passed on unchanged, so Git Bash receives -c and the locator script.
rem No labels and no goto, so the file still runs when a checkout gives it LF line endings.
setlocal
set "AC_GIT_BASH="
rem CLAUDE_CODE_GIT_BASH_PATH counts only when it names a file; a folder is skipped.
if defined CLAUDE_CODE_GIT_BASH_PATH if exist "%CLAUDE_CODE_GIT_BASH_PATH%" if not exist "%CLAUDE_CODE_GIT_BASH_PATH%\" set "AC_GIT_BASH=%CLAUDE_CODE_GIT_BASH_PATH%"
if not defined AC_GIT_BASH if exist "%ProgramFiles%\Git\bin\bash.exe" set "AC_GIT_BASH=%ProgramFiles%\Git\bin\bash.exe"
if not defined AC_GIT_BASH if exist "%ProgramFiles%\Git\usr\bin\bash.exe" set "AC_GIT_BASH=%ProgramFiles%\Git\usr\bin\bash.exe"
if not defined AC_GIT_BASH if defined ProgramFiles(x86) if exist "%ProgramFiles(x86)%\Git\bin\bash.exe" set "AC_GIT_BASH=%ProgramFiles(x86)%\Git\bin\bash.exe"
if not defined AC_GIT_BASH if exist "%LOCALAPPDATA%\Programs\Git\bin\bash.exe" set "AC_GIT_BASH=%LOCALAPPDATA%\Programs\Git\bin\bash.exe"
rem git.exe sits in Git\cmd or in Git\mingw64\bin, depending on the PATH, so both parent levels are tried.
if not defined AC_GIT_BASH for /f "delims=" %%G in ('where git.exe 2^>nul') do if not defined AC_GIT_BASH if exist "%%~dpG..\bin\bash.exe" set "AC_GIT_BASH=%%~dpG..\bin\bash.exe"
if not defined AC_GIT_BASH for /f "delims=" %%G in ('where git.exe 2^>nul') do if not defined AC_GIT_BASH if exist "%%~dpG..\..\bin\bash.exe" set "AC_GIT_BASH=%%~dpG..\..\bin\bash.exe"
if not defined AC_GIT_BASH echo eversis-collections: Git for Windows - Git Bash - is required to start this MCP server. 1>&2
if not defined AC_GIT_BASH echo Install Git for Windows, or set CLAUDE_CODE_GIT_BASH_PATH to the full path of bash.exe. 1>&2
if not defined AC_GIT_BASH exit /b 1
"%AC_GIT_BASH%" %*
exit /b %ERRORLEVEL%
