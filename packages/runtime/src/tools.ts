import { Ajv } from "ajv";
import type { ValidateFunction } from "ajv";
import type { JsonSchema, ToolContext, ToolDefinition } from "./types.js";

const ajv = new Ajv({ allErrors: true, strict: false });

interface RegisteredTool {
  definition: ToolDefinition;
  validate: ValidateFunction;
}

export class ToolRegistry {
  private readonly entries = new Map<string, RegisteredTool>();

  register(definition: ToolDefinition): void {
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(definition.name)) {
      throw new Error(`工具名称无效：${definition.name}`);
    }
    if (this.entries.has(definition.name)) {
      throw new Error(`工具已注册：${definition.name}`);
    }

    const validate = ajv.compile(definition.inputSchema as object);
    this.entries.set(definition.name, { definition, validate });
  }

  definitions(): Array<{ name: string; description: string; inputSchema: JsonSchema }> {
    return [...this.entries.values()].map(({ definition }) => ({
      name: definition.name,
      description: definition.description,
      inputSchema: definition.inputSchema,
    }));
  }

  async invoke(name: string, argumentsValue: unknown, context: ToolContext): Promise<unknown> {
    const entry = this.entries.get(name);
    if (!entry) throw new Error(`未知工具：${name}`);
    if (!entry.validate(argumentsValue)) {
      const details = entry.validate.errors?.map((error) => `${error.instancePath || "/"} ${error.message}`).join("; ");
      throw new Error(`工具参数无效：${details ?? "schema validation failed"}`);
    }
    return entry.definition.execute(argumentsValue, context);
  }
}
