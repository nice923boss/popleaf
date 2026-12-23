@echo off
setlocal
cd /d "%~dp0"
where npm >nul 2>nul || (echo Node.js is required: https://nodejs.org & exit /b 1)
where cargo >nul 2>nul || (echo Rust is required: https://rustup.rs & exit /b 1)
if exist "target\release\PopleafStudio.exe" "target\release\PopleafStudio.exe" --quit
rustup target add wasm32-unknown-unknown || exit /b 1
node web\tools\wasm.mjs || exit /b 1
pushd web
if not exist node_modules call npm install || (popd & exit /b 1)
call npm run build || (popd & exit /b 1)
popd
cargo build --release -p popleaf-app -p popleaf-cli -j 6 || exit /b 1
echo.
echo Done: target\release\PopleafStudio.exe and target\release\popleaf.exe
