// Prints the bundle id of the frontmost application.
function run() {
  var se = Application("System Events");
  var procs = se.processes.whose({ frontmost: true });
  if (procs.length === 0) return "";
  return procs[0].bundleIdentifier();
}
