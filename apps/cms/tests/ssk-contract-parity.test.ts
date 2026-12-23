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
  properties?: Record<string, Schema>;
  required?: string[];
  enum?: string[];
};
type Operation = { operationId?: string; "x-permission"?: string };
type Contract = {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, Schema> };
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

/** What a client has to know of a schema: its fields, those that are always there, its words. */
const shape = (schema: Schema | undefined) => ({
  properties: Object.keys(schema?.properties ?? {}).sort(),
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
      expect(shape(served.components.schemas[name])).toEqual(
        shape(counterpart)
      );
    });
  }

  test("every operation is on the same path, with the same method and permission", () => {
    const planned = operations(product);

    for (const [id, where] of operations(served)) {
      expect(`${id}: ${where}`).toBe(`${id}: ${planned.get(id)}`);
    }
  });
});
