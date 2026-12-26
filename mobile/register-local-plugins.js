/* cap sync rewrites the iOS plugin list and drops local (non-npm) plugins, so add them back after every sync. */
const fs = require("fs");
const file = "ios/App/App/capacitor.config.json";
const config = JSON.parse(fs.readFileSync(file, "utf8"));
const local = ["KeychainStore", "GitHubSignIn"];
config.packageClassList = [...new Set([...(config.packageClassList || []), ...local])];
fs.writeFileSync(file, JSON.stringify(config, null, "\t") + "\n");
console.log("Registered local iOS plugins:", local.join(", "));
