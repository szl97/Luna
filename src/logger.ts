import pino from "pino";
import fs from "node:fs";
import path from "node:path";
import { Transform } from "node:stream";

// 确保日志目录存在
const logDir = path.resolve(process.cwd(), "logs");
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

// 文件日志流（JSON 格式）
const logFilePath = path.join(logDir, "luna.log");
const fileStream = pino.destination({ dest: logFilePath, sync: true });

// 控制台格式化流：将 JSON 日志转为可读格式，同步写入
const prettyStream = new Transform({
  transform(chunk, _encoding, callback) {
    try {
      const obj = JSON.parse(chunk.toString());
      const time = new Date(obj.time).toLocaleString("zh-CN", {
        timeZone: "Asia/Shanghai",
        hour12: false,
      });
      const level = (obj.level || "INFO").padEnd(5);
      callback(null, `[${time}] ${level}: ${obj.msg}\n`);
    } catch {
      callback(null, chunk);
    }
  },
});
prettyStream.pipe(process.stdout);

export const logger = pino(
  {
    level: "debug",
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level(label) {
        return { level: label.toUpperCase() };
      },
    },
  },
  pino.multistream([
    { level: "info", stream: prettyStream },
    { level: "debug", stream: fileStream },
  ])
);
