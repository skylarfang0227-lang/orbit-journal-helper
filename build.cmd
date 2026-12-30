@echo off
cd /d "%~dp0"
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /win32manifest:OrbitHost.manifest /optimize+ /codepage:65001 /out:OrbitJournalHelper.exe /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /resource:web\offline.js,offline.js /resource:web\index.html,index.html /resource:web\app.js,app.js /resource:web\controls.js,controls.js /resource:web\sky.js,sky.js /resource:web\style.css,style.css /resource:web\luna.webp,luna.webp Main.cs Server.cs Composer.cs Markdown.cs
if errorlevel 1 pause
