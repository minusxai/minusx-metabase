// The sheet host URL and the Apps Script frame which actually relays RPCs can differ.
export const parentOrigin = () => window.location.ancestorOrigins?.[0]

export function isParentMessage(event: MessageEvent) {
  const origin = parentOrigin()
  return window.parent !== window && event.source === window.parent && (!origin || origin === event.origin)
}

export function parentTargetOrigin(origin = parentOrigin()) {
  // Opaque sandbox frames can only be addressed with a wildcard.
  return origin && origin !== 'null' ? origin : '*'
}

export function isDevelopmentTurn(event: MessageEvent, isDevelopment: boolean) {
  const request = event.data
  return isDevelopment && isParentMessage(event) && request?.type === 'CROSS_TAB_REQUEST' &&
    typeof request.uuid === 'string' && typeof request.message === 'string'
}
