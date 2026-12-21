import { TSDocParser } from '@microsoft/tsdoc';
import ts from 'typescript';

const parser = new TSDocParser();

export default {
  meta: { type: 'problem', schema: [] },
  create(context) {
    const source = context.sourceCode;
    const services = source.parserServices;
    const checker = services.program.getTypeChecker();

    return {
      Program(root) {
        const file = services.esTreeNodeToTSNodeMap.get(root);
        const exported = new Set();
        const module = checker.getSymbolAtLocation(file);
        if (module) {
          for (const symbol of checker.getExportsOfModule(module)) {
            const target =
              symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
            for (const declaration of target.declarations ?? []) exported.add(declaration);
          }
        }

        function visit(node) {
          const isClass = ts.isClassDeclaration(node) || ts.isClassExpression(node);
          const isFunction =
            ts.isFunctionDeclaration(node) ||
            ts.isArrowFunction(node) ||
            ts.isFunctionExpression(node);
          const property = ts.isPropertySignature(node) && ts.isInterfaceDeclaration(node.parent);
          const variable =
            (isFunction || isClass) && ts.isVariableDeclaration(node.parent)
              ? node.parent
              : undefined;
          const owner = variable
            ? variable.parent.parent
            : ts.isExportAssignment(node.parent)
              ? node.parent
              : node;
          const publicApi =
            exported.has(variable ?? node) ||
            (ts.isExportAssignment(node.parent) && !node.parent.isExportEquals);
          const required =
            property || (publicApi && (isClass || isFunction || ts.isInterfaceDeclaration(node)));
          const doc = owner.jsDoc?.at(-1);
          const report = (message) =>
            context.report({ loc: source.getLocFromIndex(owner.getStart(file)), message });

          if (!doc && required) report('Missing TSDoc description.');
          if (doc && !ts.isVariableStatement(node) && !ts.isExportAssignment(node)) {
            const parsed = parser.parseString(doc.getText(file));
            const comment = parsed.docComment;
            for (const issue of parsed.log.messages) report(issue.unformattedText);
            const summary = ts.getTextOfJSDocComment(doc.comment)?.trim();
            if (required && !summary) report('Provide a TSDoc summary.');
            if (property && summary?.includes('\n'))
              report('Keep the property description on one line.');
            const example = comment.customBlocks.some(
              (block) => block.blockTag.tagName === '@example',
            );
            if (example && !(publicApi && isClass))
              report('Reserve @example for exported classes.');
            if (required && isClass && !example) report('Include @example for the exported class.');
            if (required && isFunction) {
              for (const [index, param] of node.parameters.entries()) {
                if (!ts.isIdentifier(param.name) && !comment.params.blocks[index]) {
                  report('Missing @param for destructured argument ' + (index + 1) + '.');
                }
                if (
                  ts.isIdentifier(param.name) &&
                  !comment.params.tryGetBlockByName(param.name.text)
                ) {
                  report('Missing @param for ' + param.name.text + '.');
                }
              }
              const signature = checker.getSignatureFromDeclaration(node);
              if (signature && !comment.returnsBlock) {
                const result = checker.getAwaitedType(signature.getReturnType());
                if (
                  result &&
                  !(
                    result.flags &
                    (ts.TypeFlags.Void | ts.TypeFlags.Never | ts.TypeFlags.Undefined)
                  )
                ) {
                  report('Include @returns for the return value.');
                }
              }
            }
          }
          ts.forEachChild(node, visit);
        }
        ts.forEachChild(file, visit);
      },
    };
  },
};
