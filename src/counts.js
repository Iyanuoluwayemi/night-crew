export function counts(results) {
  return results.map((item) => ({
    caseId: item.caseId, library: item.library, operation: item.operation,
    kills: item.kills, survived: item.survived, lost: item.lost
  }));
}

export function totals(list) {
  return list.reduce((sum, item) => ({
    kills: sum.kills + item.kills, survived: sum.survived + item.survived, lost: sum.lost + item.lost
  }), { kills: 0, survived: 0, lost: 0 });
}

export function candidatesFrom(results) {
  return results.filter((item) => item.lost > 0).map((item) => ({
    key: item.caseId, file: item.file, library: item.library, operation: item.operation,
    rule: "loses data when killed",
    message: `${item.lost} of ${item.kills} kills lost the file: ${item.failures?.[0]?.detail || "data was lost"}`,
    evidence: item.failures?.slice(0, 5) || []
  }));
}
