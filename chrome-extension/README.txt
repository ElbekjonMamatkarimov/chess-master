Crown & Tempo — Google Chrome Extension v3.1 (Universal Web + Stockfish 19 NNUE)
================================================================================

How to install in Google Chrome / Edge / Brave:
1. Unzip this folder to a permanent location on your computer.
2. Open chrome://extensions in your browser.
3. Enable "Developer mode" in the top-right corner.
4. Click "Load unpacked" and select the unzipped folder.
5. Click the Crown & Tempo extension icon on any chess website!

Architecture & Engine:
- Universal Board Detector: Works on Chess.com, Lichess, Crown & Tempo, and any generic HTML/SVG/table/canvas chess board (including same-origin iframes)
- Universal Player Clock & 4-Gear Speed Controller: Auto-reads player clock (DEEP / BALANCED / FAST / PANIC / UNLIMITED) with 50ms forced & early opening bypass
- Automatic Orientation & Geometry: Infers White/Black orientation from CSS classes, coordinate labels (1/8, a/h), and piece layout, mapping a1–h8 to exact viewport coordinates
- Universal Move Execution: Hybrid pointer/mouse click + smooth drag fallback + Queen promotion picker support
- Resilient MutationObserver Sync: Full UCI move history & half-move tracking with Stockfish 19 NNUE (Skill Level 20, Hash 256MB, Auto Threads, MultiPV 1 Auto-Play / MultiPV 3 Arrows)
- Live HUD & Popup Status: Shows detected board, orientation, clock, active gear, turn duration, live depth, nodes/sec, eval score, and Auto-Idle on game over
