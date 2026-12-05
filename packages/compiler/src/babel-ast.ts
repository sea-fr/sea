export interface AstNode {
  type: string;
  start?: number | null;
  end?: number | null;
  [key: string]: unknown;
}

export interface AstIdentifier extends AstNode {
  type: 'Identifier';
  name: string;
}

export interface AstStringLiteral extends AstNode {
  type: 'StringLiteral';
  value: string;
}

export interface AstNumericLiteral extends AstNode {
  type: 'NumericLiteral';
  value: number;
}

export interface AstBooleanLiteral extends AstNode {
  type: 'BooleanLiteral';
  value: boolean;
}

export interface AstObjectProperty extends AstNode {
  type: 'ObjectProperty';
  key: AstIdentifier | AstStringLiteral | AstNode;
  value: AstNode;
  computed: boolean;
  shorthand: boolean;
}

export interface AstRestElement extends AstNode {
  type: 'RestElement';
  argument: AstNode;
}

export interface AstAssignmentPattern extends AstNode {
  type: 'AssignmentPattern';
  left: AstNode;
  right: AstNode;
}

export interface AstObjectPattern extends AstNode {
  type: 'ObjectPattern';
  properties: Array<AstObjectProperty | AstRestElement>;
}

export interface AstArrayPattern extends AstNode {
  type: 'ArrayPattern';
  elements: Array<AstNode | null>;
}

export interface AstImportSpecifier extends AstNode {
  type: 'ImportSpecifier';
  importKind?: 'type' | 'typeof' | 'value';
  imported: AstIdentifier | AstStringLiteral;
  local: AstIdentifier;
}

export interface AstImportDefaultSpecifier extends AstNode {
  type: 'ImportDefaultSpecifier';
  local: AstIdentifier;
}

export interface AstImportNamespaceSpecifier extends AstNode {
  type: 'ImportNamespaceSpecifier';
  local: AstIdentifier;
}

export interface AstImportDeclaration extends AstNode {
  type: 'ImportDeclaration';
  importKind?: 'type' | 'typeof' | 'value';
  specifiers: Array<
    AstImportSpecifier | AstImportDefaultSpecifier | AstImportNamespaceSpecifier
  >;
  source: AstStringLiteral;
}

export interface AstVariableDeclarator extends AstNode {
  type: 'VariableDeclarator';
  id: AstNode;
  init: AstNode | null;
}

export interface AstVariableDeclaration extends AstNode {
  type: 'VariableDeclaration';
  kind: 'var' | 'let' | 'const';
  declarations: AstVariableDeclarator[];
}

export interface AstCallExpression extends AstNode {
  type: 'CallExpression';
  callee: AstNode;
  arguments: AstNode[];
}

export interface AstAssignmentExpression extends AstNode {
  type: 'AssignmentExpression';
  operator: string;
  left: AstNode;
  right: AstNode;
}

export interface AstUpdateExpression extends AstNode {
  type: 'UpdateExpression';
  operator: '++' | '--';
  prefix: boolean;
  argument: AstNode;
}

export interface AstMemberExpression extends AstNode {
  type: 'MemberExpression' | 'OptionalMemberExpression';
  computed: boolean;
  object: AstNode;
  property: AstNode;
}

export interface AstUnaryExpression extends AstNode {
  type: 'UnaryExpression';
  operator: string;
  argument: AstNode;
}

export interface AstBinaryExpression extends AstNode {
  type: 'BinaryExpression';
  operator: string;
  left: AstNode;
  right: AstNode;
}

export interface AstFunctionLike extends AstNode {
  type: 'FunctionDeclaration' | 'FunctionExpression' | 'ArrowFunctionExpression';
  id?: AstIdentifier | null;
  params: AstNode[];
}

export interface AstBlockStatement extends AstNode {
  type: 'BlockStatement';
  body: AstNode[];
}

export interface AstCatchClause extends AstNode {
  type: 'CatchClause';
  param: AstNode | null;
}

export interface AstExportNamedDeclaration extends AstNode {
  type: 'ExportNamedDeclaration';
  exportKind?: 'type' | 'value';
}

export interface AstExpressionStatement extends AstNode {
  type: 'ExpressionStatement';
  expression: AstNode;
}

export interface AstTsWrapper extends AstNode {
  type: 'TSAsExpression' | 'TSSatisfiesExpression' | 'TSNonNullExpression' | 'TSTypeAssertion';
  expression: AstNode;
}

export interface AstFile extends AstNode {
  type: 'File';
  program: AstNode & {
    type: 'Program';
    body: AstNode[];
  };
}
