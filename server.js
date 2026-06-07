const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { createClient } = require("redis");

const PORT = process.env.PORT || 3000;
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

app.get("/health", (req, res) => {
  res.json({ ok: true });
});

function cleanText(value, maxLength) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, maxLength);
}

async function main() {
  const redis = createClient({ url: REDIS_URL });

  redis.on("error", (err) => {
    console.error("Redis error:", err.message);
  });

  await redis.connect();
  console.log("Conectado a Redis:", REDIS_URL);

  io.on("connection", async (socket) => {
    let username = "Anon";

    console.log("Usuario conectado:", socket.id);

    try {
      const savedMessages = await redis.lRange("chat:messages", 0, 49);
      const history = savedMessages.reverse().map((item) => JSON.parse(item));
      socket.emit("chat_history", history);
    } catch (err) {
      console.error("No se pudo cargar historial:", err.message);
    }

    socket.on("set_username", (name) => {
      username = cleanText(name, 20) || "Anon";

      socket.emit("system_message", {
        text: `Entraste como ${username}`,
        time: new Date().toISOString()
      });

      socket.broadcast.emit("system_message", {
        text: `${username} se conectó`,
        time: new Date().toISOString()
      });
    });

    socket.on("chat_message", async (data) => {
      const text = cleanText(data.text, 300);

      if (!text) return;

      const message = {
        user: username,
        text,
        time: new Date().toISOString()
      };

      io.emit("chat_message", message);

      try {
        await redis.lPush("chat:messages", JSON.stringify(message));
        await redis.lTrim("chat:messages", 0, 49);
      } catch (err) {
        console.error("No se pudo guardar mensaje:", err.message);
      }
    });

    socket.on("disconnect", () => {
      socket.broadcast.emit("system_message", {
        text: `${username} salió`,
        time: new Date().toISOString()
      });

      console.log("Usuario desconectado:", socket.id);
    });
  });

  server.listen(PORT, () => {
    console.log(`Chat corriendo en http://localhost:${PORT}`);
  });

  process.on("SIGTERM", async () => {
    console.log("Cerrando servidor...");
    server.close();
    await redis.quit();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("Error iniciando app:", err);
  process.exit(1);
});