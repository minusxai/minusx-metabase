import type { QuerySelectorMap } from "extension/types";
import { get } from "lodash";
import { RPCs, utils } from "web";
import { ActionRenderInfo, DefaultMessageContent } from "web/types"
import 'reflect-metadata';

export interface App<T> {
  getState: () => Promise<T>;
  getQuerySelectorMap: () => Promise<QuerySelectorMap>;
}

interface ActionMetadata {
  labelRunning: string;
  labelDone: string;
  labelTask?: string; 
  description: string;
  renderBody: Function;
}

export function Action(metadata: ActionMetadata) {
  return function (
    target: Object,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor
  ) {
    // Attach metadata to the method using Reflect API
    Reflect.defineMetadata('actionMetadata', metadata, target, propertyKey);
  };
}

// export type ActionReturn = string | void | Promise<string | void>
// export type CheckMethods<T> = { [K in keyof T]: T[K] extends Function ?
//   ((...args: any) => ActionReturn) : T[K] }
export abstract class AppController<T> {
  protected app: App<T>;
  protected actionSignal?: AbortSignal;

  constructor(app: App<T>) {
    this.app = app;
  }

  // 0. Exposed actions --------------------------------------------
  @Action({
    labelRunning: "Completing task",
    labelDone: "Task Done",
    description: "Marks the task as done if the users' task is accomplished.",
    renderBody: ({ taskDone }: { taskDone: boolean }) => {
      return {text: null, code: null}
    }
  })
  async markTaskDone({ taskDone }: { taskDone: boolean }) {
    return;
  }

  @Action({
    labelRunning: "Responding to user",
    labelDone: "Reply Sent",
    description: "Responds to the user with the given content.",
    renderBody: ({ content }: { content: string }) => {
      return {text: null, code: null}
    }
  })
  talkToUser({ content }: { content: string }) {
    return this.respondToUser({ content });
  }

  @Action({
    labelRunning: "Responding to user",
    labelDone: "Reply Sent",
    description: "Responds to the user with the given content.",
    renderBody: ({ content }: { content: string }) => {
      return {text: null, code: null}
    }
  })
  TalkToUser({ content }: { content: string }) {
    return this.respondToUser({ content });
  }
  

  // 1. Internal actions --------------------------------------------
  respondToUser({ content }: { content: string }) {
    const actionContent: DefaultMessageContent = {
      type: "DEFAULT",
      text: content,
      images: [],
    };
    return actionContent;
  }

  async wait({ time }: { time: number }) {
    await utils.sleep(time);
  }

  async uClick({ query, index = 0 }) {
    const selectorMap = await this.app.getQuerySelectorMap();
    this.actionSignal?.throwIfAborted();
    const selector = selectorMap[query];
    return await RPCs.uClick(selector, index);
  }

  async uDblClick({ query, index = 0 }) {
    const selectorMap = await this.app.getQuerySelectorMap();
    this.actionSignal?.throwIfAborted();
    const selector = selectorMap[query];
    return await RPCs.uDblClick(selector, index);
  }

  async scrollIntoView({ query, index = 0 }) {
    const selectorMap = await this.app.getQuerySelectorMap();
    this.actionSignal?.throwIfAborted();
    const selector = selectorMap[query];
    return await RPCs.scrollIntoView(selector, index);
  }

  async uHighlight({ query, index = 0 }) {
    const selectorMap = await this.app.getQuerySelectorMap();
    this.actionSignal?.throwIfAborted();
    const selector = selectorMap[query];
    return await RPCs.uHighlight(selector, index);
  }

  async setValue({ query, value = "", index = 0 }) {
    const selectorMap = await this.app.getQuerySelectorMap();
    this.actionSignal?.throwIfAborted();
    const selector = selectorMap[query];
    await getRippleEffect(selector, index, this.actionSignal);
    await this.uDblClick({ query, index });
    this.actionSignal?.throwIfAborted();
    await RPCs.typeText(selector, '{ArrowLeft}', index)
    this.actionSignal?.throwIfAborted();
    await RPCs.uSelectAllText(true)
    this.actionSignal?.throwIfAborted();
    await RPCs.dragAndDropText(selector, value, index)
    this.actionSignal?.throwIfAborted();
    await RPCs.typeText(selector, '{ArrowLeft}', index)
  }

  async runAction(fn: string, args: any, signal?: AbortSignal) {
    let renderInfo: ActionRenderInfo = {}
    // @ts-ignore: Check if controller has function and execute!
    let preExecutionState = await this.app.getState();
    signal?.throwIfAborted();
    // Nested tool methods keep their own turn signal, including across awaits.
    const invocation: this = Object.create(this);
    invocation.actionSignal = signal;
    const result = await invocation[fn](args);
    signal?.throwIfAborted();
    // get render info if it exists
    const metadata = Reflect.getMetadata('actionMetadata', this, fn);
    if (metadata) {
      let renderBody = metadata['renderBody']
      if (typeof renderBody === 'function') {
        renderInfo = await renderBody(args, preExecutionState, result)
      }
    }
    return {
      type: 'BLANK',
      ...result,
      renderInfo
    }
  }
}

const getRippleEffect = async (selector, index, signal?: AbortSignal) => {
  const queryResponse = await RPCs.queryDOMSingle({ selector });
  const coords = get(queryResponse, `[${index}].coords`);
  signal?.throwIfAborted();
  if (coords) {
    const { x, y } = coords;
    const rippleTime = 500;
    const numRipples = 2;
    RPCs.ripple(x, y, rippleTime, {
      "background-color": "rgba(22, 160, 133, 1.0)",
      animation: `web-agent-ripple ${
        rippleTime / (1000 * numRipples)
      }s infinite`,
    });
  }
};
