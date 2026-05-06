export const TradeState = {
  None: 0,
  Created: 1,
  Funded: 2,
  TaskOngoing: 3,
  Delivered: 4,
  Settled: 5,
  Cancelled: 6,
  Expired: 7,
} as const;

export type TradeStateValue = (typeof TradeState)[keyof typeof TradeState];
