// TODO: gating check -- query ReputationRegistry before selecting seller
export async function checkGating(sellerAgentId: number): Promise<boolean> {
  // TODO: read minRepScore from trade params, compare to registry summary
  return true;
}
