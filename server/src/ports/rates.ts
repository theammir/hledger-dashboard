// Daily exchange rates come from a library of their own (ADR 0035). Its contract
// is the port: the app uses these types as they are, and main.ts builds the
// library over hledger.
export type {
  RateRow,
  Rates,
  RatesBasis,
  RatesKeep,
  RatesUpdate,
} from "@hledger-dashboard/rates";
