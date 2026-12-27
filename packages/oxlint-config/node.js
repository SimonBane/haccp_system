import base from "./base.js";

/** @satisfies {import('oxlint').OxlintConfig} */
export default { ...base, env: { ...base.env, node: true } };
