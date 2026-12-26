// node-postgres returns BIGINT (int8) as strings to preserve precision.
// The pipeline combines real pg rows with numeric sample rows, so convert
// at the summation boundary; otherwise 0 + '850000' + '680000' concatenates.
export function pipelineTotal(deals) {
  return deals.reduce((total, deal) => total + Number(deal.amount_cents ?? 0), 0);
}
