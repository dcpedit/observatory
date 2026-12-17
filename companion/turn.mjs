// Only the main assistant's normal end of turn can finish a prompt.
export function endsTurn(record) {
  return record.message?.stop_reason === 'end_turn' && !record.isApiErrorMessage &&
    !record.isSidechain && !record.message.error && !record.error
}
