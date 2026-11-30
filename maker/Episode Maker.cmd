@echo off
title Podcast Picks - Episode Maker
cd /d "%~dp0"
rem Private files (show list, settings, work) live in %USERPROFILE%\PodcastPicks-data, never in this folder.
set "DATA=%USERPROFILE%\PodcastPicks-data"
if defined PODCASTPICKS_DATA set "DATA=%PODCASTPICKS_DATA%"
node maker.mjs start
if errorlevel 1 ( pause & exit /b )
:menu
echo.
echo  Podcast Picks - Episode Maker
echo  1  Get new episodes
echo  2  Prepare them for Seedie (transcribe)
echo  3  Package for the phone (after Seedie)
echo  4  Status
echo  Q  Quit
set "c="
set /p c=Choose:
if /i "%c%"=="1" goto fetch
if /i "%c%"=="2" goto prepare
if /i "%c%"=="3" goto package
if /i "%c%"=="4" goto status
if /i "%c%"=="q" exit /b
goto menu

:fetch
set "d=7"
set /p d=How many days back? (press Enter for 7):
node maker.mjs fetch --days %d%
goto menu

:prepare
node maker.mjs prepare
if exist "%DATA%\work" explorer "%DATA%\work"
goto menu

:package
node maker.mjs package
goto menu

:status
node maker.mjs status
goto menu
