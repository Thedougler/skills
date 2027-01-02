// The client for omp's model role `judge`, which `next-issue` and `label-issues` share. The skill labeling-issues has a
// symlink to this file, and the skills CLI installs a copy of it there. It isn't executable, so no command is made of it.
import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

export type Answer = {
  choice: string;
  confidence: number;
  noul: number;
  score: number;
};
export type Judge = {
  /** Asks the model role `judge`, or the model with omp's name for it. */
  ask(
    state: object,
    questions: object,
    model?: string,
  ): Promise<Record<string, Answer>>;
  /** The smallest context window, in tokens, of the role's model and its fallbacks: each question can go to any of them. */
  window(): Promise<number>;
  stop(): void;
};

type Reply = { model: string; answers: Record<string, Answer> };
type Model = { id: string; contextWindow: number | null };

/**
 * omp's gateway, with the user's own credentials and fallbacks: omp://auth-broker-gateway.md, "stdio". With a limit, it
 * ends after that many ms, and every open question fails.
 */
export function startJudge(limitMs?: number): Judge {
  const omp = spawn("omp", ["auth-gateway", "stdio"], {
    stdio: ["pipe", "pipe", "inherit"],
    timeout: limitMs,
  });
  const waiting = new Map<number, PromiseWithResolvers<Reply>>();
  let ended: Error | undefined;
  let id = 0;
  const end = (error: Error) => {
    ended ??= error;
    for (const { reject } of waiting.values()) reject(ended);
    waiting.clear();
  };
  const late = limitMs ? `, or gave none in ${limitMs / 1000} s` : "";
  omp.on("error", end);
  omp.stdin.on("error", end);
  omp.on("close", () =>
    end(new Error(`omp auth-gateway ended without an answer${late}`)),
  );
  createInterface({ input: omp.stdout }).on("line", (line) => {
    const answer = JSON.parse(line);
    const request = waiting.get(answer.id);
    waiting.delete(answer.id);
    if (answer.status === 200) request?.resolve(answer.body);
    else request?.reject(new Error(`the judge failed: ${line}`));
  });
  const omps = async (...args: string[]) => {
    const { stdout } = await promisify(execFile)("omp", args, {
      maxBuffer: 64 * 1024 * 1024,
      timeout: limitMs,
    });
    return JSON.parse(stdout);
  };
  const send = (
    state: object,
    questions: object,
    model = "@judge",
  ): Promise<Reply> => {
    if (ended) return Promise.reject(ended);
    const request = Promise.withResolvers<Reply>();
    waiting.set(++id, request);
    const body = { model, state, questions };
    omp.stdin.write(`${JSON.stringify({ id, path: "/v1/systemone", body })}\n`);
    return request.promise;
  };
  return {
    ask: async (state, questions, model) =>
      (await send(state, questions, model)).answers,
    async window() {
      const [chains, catalog] = await Promise.all([
        omps("config", "get", "retry.fallbackChains", "--json"),
        omps("models", "--kind", "judge", "--json"),
      ]);
      // An answer adds a date to the name that the catalog has, and leaves out a suffix such as `:free`.
      const known = (catalog.models as Model[])
        .flatMap(({ id, contextWindow }) =>
          contextWindow ? [{ name: id.split(":")[0], contextWindow }] : [],
        )
        .sort((a, b) => b.name.length - a.name.length);
      // The smallest window suits every model that the catalog doesn't know.
      const smallest = Math.min(...known.map((one) => one.contextWindow));
      // A selector can be an alias, and only an answer says which model it is.
      const question = { type: "noul", instructions: "Is `text` a greeting?" };
      const chain: string[] = ["@judge", ...(chains.value.judge ?? [])];
      const windows = await Promise.allSettled(
        chain.map(async (selector) => {
          const { model } = await send(
            { text: "Hello" },
            { question },
            selector,
          );
          const found = known.find(({ name }) => model.startsWith(name));
          return found?.contextWindow ?? smallest;
        }),
      );
      const answered = windows.flatMap((one) =>
        one.status === "fulfilled" ? [one.value] : [],
      );
      if (answered.length === 0)
        throw (windows[0] as PromiseRejectedResult).reason;
      return Math.min(...answered);
    },
    stop: () => void omp.kill(), // it can stay up after its input ends
  };
}
