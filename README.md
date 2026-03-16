# Pixel Garden

A realtime, pixelated grid garden where anyone can plant a pixel flower with a message. Built with Node.js, Express, WebSockets, and SQLite.

## Features
- **Real-time Interaction:** See flowers planted by others instantly via WebSockets.
- **Persistent Storage:** Flowers and messages are saved to a local SQLite database.
- **Pixel Art Aesthetic:** A beautiful, retro-style pixel garden interface.

## Quick Start

### Prerequisites
- Node.js (v18 or higher recommended)
- npm or yarn

### Installation
1. Clone the repository:
   ```bash
   git clone <repository-url>
   cd "pixel garden"
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

### Running the Application

**Development Mode** (auto-restarts on changes)
```bash
npm run dev
```

**Production Mode**
```bash
npm start
```

The application will be running at `http://localhost:3000` (or the port specified in your environment variables).

## Tech Stack
- **Backend:** Node.js, Express
- **Database:** SQLite (using `better-sqlite3`)
- **Real-time:** `ws` (WebSockets)
- **Frontend:** HTML, CSS, Vanilla JavaScript

## Application Structure
- `/public/` - Static assets (HTML, CSS, JS frontend logic)
  - `index.html` - The main layout
  - `index.css` - Styling and layout for the garden and pixel aesthetics
  - `app.js` - Main frontend initialization
  - `terrain.js` - Canvas and real-time WebSocket rendering logic
- `server.js` - The main Express and WebSocket server setup
- `flowers.db` - The SQLite database file (generated automatically on first run)

## License
[MIT](LICENSE)
