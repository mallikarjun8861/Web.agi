
@echo off
setlocal EnableExtensions

title Atlant Application Launcher

rem ============================================================
rem ATLANT APPLICATION LAUNCHER
rem API      : http://localhost:3001
rem Website  : http://localhost:19167
rem Database : PostgreSQL
rem ============================================================

rem ------------------------------------------------------------
rem CONFIGURATION
rem ------------------------------------------------------------

set "ROOT=%~dp0"
set "API_PORT=3001"
set "WEB_PORT=19167"

set "API_PACKAGE=@workspace/api-server"
set "WEB_PACKAGE=@workspace/atlant-global-india"

rem Set your PostgreSQL service name here if necessary.
rem Example: postgresql-x64-17
rem Leave blank to detect the first PostgreSQL service.

set "PG_SERVICE="

set "NODE_ENV=development"
set "API_URL=http://localhost:3001"

rem ------------------------------------------------------------
rem 1. INITIALIZE PROJECT
rem ------------------------------------------------------------

cd /d "%ROOT%" || (
    echo [ERROR] Cannot access project directory.
    goto :error
)

echo.
echo ============================================================
echo              ATLANT APPLICATION LAUNCHER
echo ============================================================
echo.

rem ------------------------------------------------------------
rem 2. CHECK NODE.JS
rem ------------------------------------------------------------

where node >nul 2>&1

if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Install Node.js 22 or a compatible version.
    goto :error
)

for /f "tokens=*" %%V in ('node --version 2^>nul') do (
    set "NODE_VERSION=%%V"
)

echo [INFO] Node.js: %NODE_VERSION%

rem ------------------------------------------------------------
rem 3. CHECK COREPACK
rem ------------------------------------------------------------

where corepack >nul 2>&1

if errorlevel 1 (
    echo [ERROR] Corepack is not available.
    goto :error
)

rem ------------------------------------------------------------
rem 4. CHECK PROJECT FILES
rem ------------------------------------------------------------

if not exist "package.json" (
    echo [ERROR] Root package.json is missing.
    goto :error
)

if not exist "pnpm-lock.yaml" (
    echo [ERROR] pnpm-lock.yaml is missing.
    goto :error
)

rem ------------------------------------------------------------
rem 5. CREATE ENVIRONMENT FILE
rem ------------------------------------------------------------

if not exist ".env" (
    if exist ".env.example" (
        copy /y ".env.example" ".env" >nul

        if errorlevel 1 (
            echo [ERROR] Failed to create .env.
            goto :error
        )

        echo [INFO] Created .env from .env.example.
        echo [WARNING] Configure your PostgreSQL credentials.
    ) else (
        echo [ERROR] .env and .env.example are missing.
        goto :error
    )
)

rem ------------------------------------------------------------
rem 6. CHECK POSTGRESQL SERVICE
rem ------------------------------------------------------------

echo.
echo [INFO] Checking PostgreSQL...

if not defined PG_SERVICE (
    for /f "tokens=*" %%S in ('powershell -NoProfile -Command "Get-Service -Name 'postgresql*' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Name"') do (
        set "PG_SERVICE=%%S"
    )
)

if not defined PG_SERVICE (
    echo [ERROR] PostgreSQL Windows service was not found.
    echo Install PostgreSQL or configure your database service.
    goto :error
)

echo [INFO] PostgreSQL service: %PG_SERVICE%

sc query "%PG_SERVICE%" | findstr /I "RUNNING" >nul

if errorlevel 1 (
    echo [INFO] Starting PostgreSQL...

    net start "%PG_SERVICE%"

    if errorlevel 1 (
        echo [ERROR] Could not start PostgreSQL.
        echo Run this script as Administrator.
        goto :error
    )
) else (
    echo [INFO] PostgreSQL is already running.
)

rem ------------------------------------------------------------
rem 7. INSTALL DEPENDENCIES
rem ------------------------------------------------------------

echo.
echo [INFO] Installing dependencies...

call corepack pnpm install --frozen-lockfile

if errorlevel 1 (
    echo [ERROR] Dependency installation failed.
    goto :error
)

rem ------------------------------------------------------------
rem 8. BUILD API
rem ------------------------------------------------------------

echo.
echo [INFO] Building Atlant API...

call corepack pnpm --filter %API_PACKAGE% build

if errorlevel 1 (
    echo [ERROR] API build failed.
    goto :error
)

rem ------------------------------------------------------------
rem 9. CHECK API PORT
rem ------------------------------------------------------------

echo.
echo [INFO] Checking API port %API_PORT%...

powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort %API_PORT% -State Listen -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }"

if errorlevel 1 (
    echo [ERROR] API port %API_PORT% is already in use.
    echo Stop the existing application and try again.
    goto :error
)

rem ------------------------------------------------------------
rem 10. CHECK WEBSITE PORT
rem ------------------------------------------------------------

echo [INFO] Checking website port %WEB_PORT%...

powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort %WEB_PORT% -State Listen -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }"

if errorlevel 1 (
    echo [ERROR] Website port %WEB_PORT% is already in use.
    echo Stop the existing application and try again.
    goto :error
)

rem ------------------------------------------------------------
rem 11. START API SERVER
rem ------------------------------------------------------------

echo.
echo [INFO] Starting Atlant API...

start "Atlant API" /D "%ROOT%" cmd /k "set ""NODE_ENV=development"" && set ""DOTENV_CONFIG_PATH=%ROOT%.env"" && call corepack pnpm --filter @workspace/api-server start"

rem ------------------------------------------------------------
rem 12. WAIT FOR API
rem ------------------------------------------------------------

echo [INFO] Waiting for API on port %API_PORT%...

powershell -NoProfile -Command "$deadline = (Get-Date).AddSeconds(60); do { try { $client = New-Object System.Net.Sockets.TcpClient; $client.Connect('127.0.0.1', %API_PORT%); $client.Close(); exit 0 } catch { Start-Sleep -Seconds 1 } } while ((Get-Date) -lt $deadline); exit 1"

if errorlevel 1 (
    echo [ERROR] API did not become available within 60 seconds.
    echo Check the Atlant API terminal for errors.
    goto :error
)

echo [SUCCESS] API is accepting connections.

rem ------------------------------------------------------------
rem 13. START WEBSITE
rem ------------------------------------------------------------

echo.
echo [INFO] Starting Atlant Website...

start "Atlant Website" /D "%ROOT%" cmd /k "set ""NODE_ENV=development"" && set ""API_URL=http://localhost:3001"" && call corepack pnpm --filter @workspace/atlant-global-india dev"

rem ------------------------------------------------------------
rem 14. OPEN WEBSITE
rem ------------------------------------------------------------

echo [INFO] Opening website in your default browser...

start "" "http://localhost:19167"

rem ------------------------------------------------------------
rem 15. SUCCESS
rem ------------------------------------------------------------

echo.
echo ============================================================
echo [SUCCESS] ATLANT APPLICATION STARTED
echo ============================================================
echo.
echo PostgreSQL : Running
echo API        : http://localhost:3001
echo Website    : http://localhost:19167
echo.
echo Keep both service terminals open.
echo Close this launcher when finished.
echo.

pause
exit /b 0

rem ------------------------------------------------------------
rem ERROR HANDLER
rem ------------------------------------------------------------

:error
echo.
echo ============================================================
echo [FAILED] ATLANT COULD NOT BE STARTED
echo ============================================================
echo.
echo Review the error messages above.
echo.
pause
exit /b 1
