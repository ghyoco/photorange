import { appendFile, cp, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(
  new URL("../node_modules/@mediapipe/tasks-vision/wasm", import.meta.url),
);
const target = fileURLToPath(new URL("../public/vision-wasm", import.meta.url));
await cp(source, target, { recursive: true });

// TFLite writes its CPU delegate info line to stderr, which Next.js treats as a browser error.
const delegateLogging = `
// Photorange routes the XNNPACK startup notice to the information log.
ModuleFactory = ((create) => (options = {}) => {
  const printErr = options.printErr ?? console.error.bind(console);
  return create({
    ...options,
    printErr(message, ...args) {
      if (typeof message === "string" &&
          message.trim() === "INFO: Created TensorFlow Lite XNNPACK delegate for CPU.") {
        console.info(message.trim());
        return;
      }
      printErr(message, ...args);
    },
  });
})(ModuleFactory);
`;

const loaders = (await readdir(source)).filter((file) =>
  /^vision_wasm.*\.js$/.test(file),
);
await Promise.all(
  loaders.map((file) => appendFile(path.join(target, file), delegateLogging)),
);
