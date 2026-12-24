/**
 * The API of the module is described twice: in the product contract, which is written before
 * the code (docs/ssk/kontrak/openapi.yaml), and in the fragment that the platform bundles and
 * serves (openapi/modules/ssk.openapi.yaml). The second one is written by hand, so a field
 * that is added to the first can be forgotten there, and a client that reads the served
 * contract never learns of it (found with issue #279).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { YAML } from "bun";
import { describe, expect, test } from "bun:test";

type Schema = {
  $ref?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  enum?: (string | null)[];
  items?: Schema;
  oneOf?: Schema[];
};
type Parameter = {
  $ref?: string;
  name?: string;
  in?: string;
  required?: boolean;
};
type Operation = {
  operationId?: string;
  "x-permission"?: string;
  parameters?: Parameter[];
};
type Contract = {
  paths: Record<string, Record<string, Operation>>;
  components: {
    schemas: Record<string, Schema>;
    parameters?: Record<string, Parameter>;
  };
};

const read = (file: string): Contract =>
  YAML.parse(
    readFileSync(path.resolve(import.meta.dir, "../../..", file), "utf8")
  ) as Contract;
const product = read("docs/ssk/kontrak/openapi.yaml");
const served = read("apps/cms/openapi/modules/ssk.openapi.yaml");

/** The served schemas whose name is not that of the product contract with "Ssk" before it. */
const OTHER_NAMES: Record<string, Schema | undefined> = {
  SskAgendaStatus: product.components.schemas.Agenda!.properties!.status,
  SskApprovalPolicy: product.components.schemas.Policy,
  SskApprovalPolicyWrite: product.components.schemas.PolicyWrite,
  SskOfficeHolderRevoke: product.components.schemas.Reason,
  SskOfficeHolderRoleKey: product.components.schemas.RoleKey,
  SskOrgLevel: product.components.schemas.Unit!.properties!.orgLevel,
  SskPublish: product.components.schemas.PublishWrite,
  SskVersionStatus: product.components.schemas.Policy!.properties!.status
};

/** The words a value may be, listed in place, in a schema of its own, per item or beside `null`. */
function wordsOf(contract: Contract, schema: Schema): string[] | null {
  if (schema.$ref) {
    const named = contract.components.schemas[schema.$ref.split("/").pop()!]!;

    return named.enum ? wordsOf(contract, named) : null;
  }
  if (schema.enum) return schema.enum.filter((word) => word !== null).sort();
  if (schema.items) return wordsOf(contract, schema.items);

  return (
    (schema.oneOf ?? []).map((one) => wordsOf(contract, one)).find(Boolean) ??
    null
  );
}

/** What a client has to know of a schema: its fields with their words, and those always there. */
const shape = (contract: Contract, schema: Schema | undefined) => ({
  properties: Object.fromEntries(
    Object.entries(schema?.properties ?? {}).map(([name, property]) => [
      name,
      wordsOf(contract, property)
    ])
  ),
  required: [...(schema?.required ?? [])].sort(),
  enum: schema?.enum ?? null
});

const operations = (contract: Contract) =>
  new Map(
    Object.entries(contract.paths).flatMap(([route, item]) =>
      Object.entries(item).flatMap(([method, operation]) =>
        operation.operationId
          ? [
              [
                operation.operationId,
                `${method} ${route} ${operation["x-permission"]}`
              ] as const
            ]
          : []
      )
    )
  );

/**
 * What a caller may put in the path and in the query of each operation. The two headers are
 * the platform's in the served contract, so they are not compared.
 */
const inputs = (contract: Contract) => {
  const resolved = (parameter: Parameter): Parameter | undefined =>
    parameter.$ref
      ? contract.components.parameters?.[parameter.$ref.split("/").pop()!]
      : parameter;

  return new Map(
    Object.values(contract.paths)
      .flatMap((item) => Object.values(item))
      .filter((operation) => operation.operationId)
      .map((operation) => [
        operation.operationId!,
        (operation.parameters ?? [])
          .map(resolved)
          .filter((entry) => entry?.in === "path" || entry?.in === "query")
          .map(
            (entry) =>
              `${entry!.in} ${entry!.name}${entry!.required ? ", required" : ""}`
          )
          .sort()
      ])
  );
};

describe("the served contract of the ssk module says what the product contract says", () => {
  const names = Object.keys(served.components.schemas);

  test("there is something to compare", () => {
    expect(names.length).toBeGreaterThan(60);
    expect(operations(served).size).toBeGreaterThan(50);
  });

  for (const name of names) {
    test(`${name} has the fields, the required fields and the words of its counterpart`, () => {
      const counterpart =
        name in OTHER_NAMES
          ? OTHER_NAMES[name]
          : product.components.schemas[name.replace(/^Ssk/, "")];

      expect(counterpart).toBeDefined();
      expect(shape(served, served.components.schemas[name])).toEqual(
        shape(product, counterpart)
      );
    });
  }

  test("every operation is on the same path, with the same method and permission", () => {
    const planned = operations(product);

    for (const [id, where] of operations(served)) {
      expect(`${id}: ${where}`).toBe(`${id}: ${planned.get(id)}`);
    }
  });

  test("every operation takes the same path and query parameters", () => {
    const planned = inputs(product);

    for (const [id, taken] of inputs(served)) {
      expect([id, ...taken]).toEqual([id, ...(planned.get(id) ?? [])]);
    }
  });
});
