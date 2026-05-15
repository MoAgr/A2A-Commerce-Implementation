// TODO: flow choreography timeline
export interface FlowStep {
  id: string;
  label: string;
  fromNode: string;
  toNode: string;
  tokenType: string;
}

export const steps: FlowStep[] = [];
// TODO: define choreography steps matching trade state machine
