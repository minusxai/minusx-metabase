import { isParentMessage, parentTargetOrigin } from './parentBridge'
import { getOrigin } from "../helpers/origin";
import { RPCKey, RPCPayload, RPCResponse } from "extension/types";
import { captureEvent } from "../tracking";
let _index = 0
const EVENT_RPC = "rpc"
const EVENT_RPC_CALLBACK = "rpc_callback"

const addCallback = (id: number, callback: Function) => {
    const handler = function(event: WindowEventMap["message"]) {
        const payload = event.data
        if (!isParentMessage(event) || payload?.id !== id ||
            (payload.type !== 'success' && payload.type !== 'error')) {
            return;
        }
        window.removeEventListener('message', handler)
        return callback(payload)
    }
    window.addEventListener('message', handler)
    return () => window.removeEventListener('message', handler)
}

export interface SendMessageOptions {
    log_rpc?: boolean
    timeout?: number
    replyTimeoutMs?: number
}

export const sendMessage = async <key extends RPCKey>(
    fn: key,
    args: RPCPayload<key>["args"],
    options: SendMessageOptions = {}
):  Promise<RPCResponse<key>> => {
  const origin = getOrigin()
  const id = _index++
  const log_rpc = options.log_rpc || false
  const timeout = options.timeout || 0
  return new Promise((resolve) => {
    if (origin == '') {
        return resolve({
            id,
            type: 'error',
            error: {
                message: 'Origin not found',
            }
        })
    }
    const start_time = Date.now()
    let deadline: ReturnType<typeof setTimeout> | undefined
    const removeCallback = addCallback(id, (payload: RPCResponse<key>) => {
        clearTimeout(deadline)
        if (log_rpc) {
            captureEvent(`${EVENT_RPC_CALLBACK}/${fn}`, {
                fn,
                args,
                id,
                timeout,
                origin,
                duration: Date.now() - start_time,
                payload,
            })
        }
        return resolve(payload)
    })
    if (log_rpc) {
        captureEvent(`${EVENT_RPC}/${fn}`, {
            fn,
            args,
            id,
            timeout,
            origin
        })
    }
    if (options.replyTimeoutMs) {
      deadline = setTimeout(() => {
        removeCallback()
        resolve({ id, type: 'error', error: { message: 'Parent did not respond' } })
      }, options.replyTimeoutMs)
    }
    window.parent.postMessage({fn, args, id, timeout}, parentTargetOrigin());
  })
}