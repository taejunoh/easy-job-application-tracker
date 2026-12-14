async function pairFromPopup(popup, origin, code) {
  // The static HTML already says "Disconnected". Startup clears the code
  // before setConnectionStatus adds the info class to the ready prompt.
  await popup.waitForText("#connectionStatus.info", "Disconnected", 10_000);
  await popup.fill("#serverUrl", origin);
  await popup.fill("#accessToken", code);
  await popup.click("#connectBtn");
}

module.exports = { pairFromPopup };
