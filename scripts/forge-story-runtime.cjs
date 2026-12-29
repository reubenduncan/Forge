const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { pathToFileURL } = require("node:url");

const workspace = path.resolve(__dirname, "..");
const [directory, project] = process.argv.slice(-2).map(file => path.resolve(file));

async function exercise(window, outputs) {
  const run = code => window.webContents.executeJavaScript(code, true);
  const wait = async (expression, label) => {
    for (let attempt = 0; attempt < 250; attempt++) {
      if (await run(expression)) return;
      const error = await run("window.runtimeError");
      if (error) throw new Error(error);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(`Timed out waiting for ${label}.`);
  };

  const scripts = ["three.min.js", "KotOR.js", "forge/forge-playtest.js"].map(file =>
    pathToFileURL(path.join(workspace, "dist", file)).href);
  const start = async () => {
    await run(`(async () => {
      document.querySelector('iframe[title="Runtime smoke test"]')?.remove();
      window.runtimeError = undefined;
      window.ready = false;
      const frame = document.createElement("iframe");
      frame.title = "Runtime smoke test";
      frame.style = "position:absolute;width:900px;height:650px";
      frame.srcdoc = "<body></body>";
      const loaded = new Promise(resolve => frame.onload = resolve);
      document.body.append(frame);
      await loaded;

      const child = frame.contentWindow;
      const fs = window.fs;
      child.fs = {
        readFile: fs.readFile, readdir: fs.readdir, stat: fs.stat, read: fs.read, close: fs.close,
        open: (path, callback) => fs.open(path, callback),
      };
      for (const source of ${JSON.stringify(scripts)}) {
        await new Promise((resolve, reject) => {
          const script = frame.contentDocument.createElement("script");
          script.src = source;
          script.onload = resolve;
          script.onerror = () => reject(new Error("Could not load " + source));
          frame.contentDocument.head.append(script);
        });
      }

      const files = ${JSON.stringify(outputs)};
      const project = ${JSON.stringify(project)};
      const read = paths => Promise.all(paths.map(file => new Promise((resolve, reject) => {
        fs.readFile(project + "/" + file, (error, bytes) =>
          error ? reject(error) : resolve([file.slice(6), new Uint8Array(bytes)]));
      })));
      const name = "fg_checkpoint";
      const readModuleBuild = module => read(files.filter(file => file === "build/modules/" + module + ".mod"));
      const data = [...await readModuleBuild(name), ...await read(files.filter(file => !file.startsWith("build/modules/")))];
      window.runtime = () => child.KotOR;
      void child.startForgeGameplayTest({
        name, files: data, readModuleBuild, electron: true, game: "KOTOR",
        directory: ${JSON.stringify(directory)},
        status: status => { if (!status) window.ready = true; },
        failed: error => window.runtimeError = error,
      }).catch(error => window.runtimeError = String(error));
    })()`);
    await wait("window.ready === true", "gameplay startup");
  };

  const interact = async tag => {
    await run(`(() => {
      const game = runtime();
      const actor = game.GameState.module.area.creatures.find(creature => creature.getTag() === ${JSON.stringify(tag)});
      if (!actor?.getConversation()) throw new Error("Actor has no conversation.");
      game.CutsceneManager.startConversation(actor.getConversation(), actor, game.GameState.getCurrentPlayer());
    })()`);
    await wait("runtime().CutsceneManager.currentReplies.length > 0", "conversation replies");
  };

  const choose = label => run(`(() => {
    const conversation = runtime().CutsceneManager;
    const reply = conversation.currentReplies.find(item => item.getCompiledString().includes(${JSON.stringify(label)}));
    if (!reply) throw new Error("Reply was unavailable: " + ${JSON.stringify(label)});
    conversation.onReplySelect(reply);
  })()`);

  const state = 'runtime().JournalManager.GetJournalEntryState("fg_transfer")';
  const journal = 'runtime().JournalManager.GeJournalEntryByTag("fg_transfer")';
  await start();
  await interact("fg_clerk");
  await choose("withdrawing");
  await wait(`${state} === 30`, "withdrawal journal state");
  assert.equal(await run('runtime().GlobalVariableManager.GetGlobalBoolean("FG_WITHDRAWN")'), true);
  assert.equal(await run(`${journal}.getName()`), "Transfer of Record");
  console.log("Withdrawal branch and localized journal title passed.");

  await start();
  await interact("fg_clerk");
  await choose("issue a permit");
  await wait(`${state} === 10 && !!runtime().InventoryManager.getItemByTag("fg_permit")`, "permit and journal");
  await run("runtime().CutsceneManager.endConversation()");
  await interact("fg_clerk");
  await choose("Open the passage");
  await wait('runtime().GameState.module?.filename === "fg_records" && runtime().GameState.module?.readyToProcessEvents', "project module transition");
  await interact("fg_archivist");
  await choose("Present the transit permit");
  await wait(`${state} === 20`, "completion journal state");
  assert.equal(await run(`${journal}.getEntryText()`), "The archivist recorded the transit.");
  console.log("Permit, inventory, project module transition and localized journal completion passed.");
}

async function main() {
  if (!fs.existsSync(path.join(directory, "chitin.key")) || !fs.existsSync(path.join(project, "forge-project.json"))) {
    throw new Error("Usage: electron scripts/forge-story-runtime.cjs <KotOR I game directory> <fixture project>");
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(project, "forge-project.json"), "utf8"));
  if (manifest.game !== "kotor" || !Array.isArray(manifest.buildOutputs)) {
    throw new Error("Build the KotOR I smoke fixture before running it.");
  }
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "forge-story-runtime-"));
  app.setPath("userData", profile);
  const host = path.join(profile, "runtime-host.html");
  fs.writeFileSync(host, "<!doctype html><title>Forge runtime smoke test</title>");
  if (process.platform === "linux") {
    app.commandLine.appendSwitch("use-angle", "swiftshader");
    app.commandLine.appendSwitch("enable-unsafe-swiftshader");
  }
  await app.whenReady();
  const window = new BrowserWindow({
    width: 1100, height: 760, show: false,
    webPreferences: {
      preload: path.join(workspace, "dist/electron/preload.js"),
      backgroundThrottling: false, sandbox: false,
    },
  });
  await window.loadFile(host);
  await exercise(window, manifest.buildOutputs);
}

main().then(() => app.exit(0)).catch(error => {
  console.error(error);
  app.exit(1);
});
