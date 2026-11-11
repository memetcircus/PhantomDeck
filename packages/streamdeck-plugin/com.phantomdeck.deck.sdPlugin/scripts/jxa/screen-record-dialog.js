function run() {
  var app = Application.currentApplication();
  app.includeStandardAdditions = true;
  try {
    var result = app.displayDialog(
      "Screen Recording\n\nQuick: 5 frames (500 ms)\nLong: 10 frames (800 ms)",
      {
        buttons: ["Cancel", "Long", "Quick"],
        defaultButton: "Quick",
        cancelButton: "Cancel",
        withTitle: "PhantomDeck Screen Rec",
        withIcon: "caution",
      },
    );
    return result.buttonReturned;
  } catch (error) {
    return "Cancel";
  }
}
