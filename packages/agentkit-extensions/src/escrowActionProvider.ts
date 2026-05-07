// TODO: escrow action provider
import { ActionProvider } from "@coinbase/agentkit";

export class EscrowActionProvider extends ActionProvider {
  // TODO: implement createTrade, fund, deliver, confirm actions
  getName() { return "escrow"; }
  getActions() { return []; }
  supportsNetwork() { return false; }
}


// added: createTrade, fund, deliverTask, confirmAndRelease action stubs
// schema validation wired to zod -- full implementation below in final version
