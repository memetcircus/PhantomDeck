// argv: ["char" | "code", key (character or numeric key code), ...modifier names]
// Modifier names: control, option, shift, command.
function run(argv) {
  var mode = argv[0];
  var key = argv[1];
  var mods = argv.slice(2).map(function (m) { return m + " down"; });
  var se = Application("System Events");
  if (mode === "code") {
    se.keyCode(parseInt(key, 10), { using: mods });
  } else if (mode === "char") {
    se.keystroke(key, { using: mods });
  } else {
    throw new Error("unknown keystroke mode");
  }
  return "ok";
}
