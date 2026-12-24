/**
 * Every text that a built operation of the SSK contract takes in, read from the contract
 * itself. The tests of the rule for texts (REQ-081) walk these lists, so an operation that
 * is added later is held to the rule without anybody thinking of it.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { YAML } from "bun";

/** What `textsOf` does not follow. A text behind one of these would go untested. */
const UNREAD = [
  "oneOf",
  "anyOf",
  "allOf",
  "prefixItems",
  "patternProperties"
] as const;

type Schema = {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, Schema>;
  items?: Schema;
  additionalProperties?: boolean | Schema;
  "x-multiline"?: true;
} & Partial<Record<(typeof UNREAD)[number], unknown>>;
type Operation = {
  operationId: string;
  parameters?: { $ref?: string; name?: string; in?: string }[];
  requestBody?: { content: Record<string, { schema: Schema }> };
};

const contract = YAML.parse(
  readFileSync(
    path.resolve(import.meta.dir, "../../../../docs/ssk/kontrak/openapi.yaml"),
    "utf8"
  )
) as {
  paths: Record<string, Record<string, Operation>>;
  components: {
    schemas: Record<string, Schema>;
    parameters: Record<string, { name: string; in: string }>;
  };
};

export const SSK_ROUTES = path.resolve(
  import.meta.dir,
  "../../src/pages/api/v1/ssk"
);
export const sskRouteFiles = readdirSync(SSK_ROUTES, {
  recursive: true,
  encoding: "utf8"
})
  .filter((file) => file.endsWith(".ts"))
  .sort();

export type BuiltOperation = {
  operationId: string;
  method: string;
  url: string;
  /** Under `SSK_ROUTES`. */
  routeFile: string;
};

const lastOf = (reference: string) => reference.split("/").at(-1)!;

/** The operations of the contract that a route file answers. */
const built = Object.entries(contract.paths).flatMap(([url, operations]) => {
  const file = url
    .replace("/api/v1/ssk/", "")
    .replace(/\{([A-Za-z]+)\}/g, "[$1]");
  const routeFile = sskRouteFiles.find(
    (candidate) =>
      candidate === `${file}.ts` || candidate === `${file}/index.ts`
  );

  return routeFile
    ? Object.entries(operations).map(([method, operation]) => ({
        operation,
        at: {
          operationId: operation.operationId,
          method: method.toUpperCase(),
          url,
          routeFile
        }
      }))
    : [];
});

/** The route files that answer an operation of the contract. */
export const contractRouteFiles: ReadonlySet<string> = new Set(
  built.map(({ at }) => at.routeFile)
);

/** The texts of a schema by path, the first entry of a list standing for all of them. */
export function textsOf(
  schema: Schema,
  at = ""
): { field: string; lines: boolean }[] {
  if (schema.$ref) {
    return textsOf(contract.components.schemas[lastOf(schema.$ref)]!, at);
  }

  const unread: string[] = UNREAD.filter((key) => Object.hasOwn(schema, key));

  if (schema.additionalProperties) unread.push("additionalProperties");
  if (unread.length > 0) {
    throw new Error(`textsOf() cannot read ${unread.join(", ")} at "${at}".`);
  }

  const under = (key: string) => (at ? `${at}.${key}` : key);

  return [
    ...([schema.type].flat().includes("string")
      ? [{ field: at, lines: schema["x-multiline"] === true }]
      : []),
    ...Object.entries(schema.properties ?? {}).flatMap(([key, entry]) =>
      textsOf(entry, under(key))
    ),
    ...(schema.items ? textsOf(schema.items, under("0")) : [])
  ];
}

export type ContractText = BuiltOperation & {
  /** `title`, `destinations.0.placeText` */
  field: string;
  /** Whether the contract lets it hold several lines. */
  lines: boolean;
};

export const contractTexts: readonly ContractText[] = built.flatMap(
  ({ operation, at }) => {
    const body = operation.requestBody?.content["application/json"];

    return body ? textsOf(body.schema).map((text) => ({ ...at, ...text })) : [];
  }
);

/** The operations that take a `search`. */
export const contractSearches: readonly BuiltOperation[] = built
  .filter(({ operation }) =>
    (operation.parameters ?? []).some((parameter) => {
      const { name, in: place } = parameter.$ref
        ? contract.components.parameters[lastOf(parameter.$ref)]!
        : parameter;

      return name === "search" && place === "query";
    })
  )
  .map(({ at }) => at);
