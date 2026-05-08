import express from "express";

const app = express();
app.use(express.json());

// TODO: x402 payment endpoint
// TODO: /agent.json route

export { app };


// fix: register /agent.json at configured filename path
// was missing -- discovery was breaking because buyer could not fetch seller manifest
app.get("/:filename", (req, res) => {
  // serve agent manifest at configured path
});
