// TODO: seller agent entry
import express from "express";

const PORT = process.env.PORT ?? 4001;
const app = express();
// TODO: load demo-state, init AgentKit, start server
app.listen(PORT, () => console.log(`Seller agent on :${PORT}`));
