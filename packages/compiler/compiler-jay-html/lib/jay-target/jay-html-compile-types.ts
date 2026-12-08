import {
    Import,
    Imports,
    typeUsesHtmlContent,
    isArrayType,
    isAtomicType,
    isEnumType,
    isObjectType,
    isPromiseType,
    isRecursiveType,
    JayImportedType,
    JayType,
} from '@jay-framework/compiler-shared';

function renderInterface(aType: JayType): string {
    let childInterfaces = [];

    let genInterface = '';
    if (isObjectType(aType)) {
        const propKeys = Object.keys(aType.props);
        if (propKeys.length === 0) genInterface = `export interface ${aType.name} {}`;
        else {
            genInterface = `export interface ${aType.name} {\n`;
            genInterface += Object.keys(aType.props)
                .map((prop) => {
                    let childType = aType.props[prop];
                    if (childType instanceof JayImportedType) {
                        const optional = childType.isOptional ? '?' : '';
                        return `  ${prop}${optional}: ${childType.name}`;
                    } else if (isObjectType(childType)) {
                        childInterfaces.push(renderInterface(childType));
                        return `  ${prop}: ${childType.name}`;
                    } else if (isArrayType(childType)) {
                        let arrayItemType = childType.itemType;
                        if (isObjectType(arrayItemType)) {
                            childInterfaces.push(renderInterface(arrayItemType));
                            return `  ${prop}: Array<${arrayItemType.name}>`;
                        }
                        if (arrayItemType instanceof JayImportedType) {
                            return `  ${prop}: Array<${arrayItemType.name}>`;
                        } else if (isRecursiveType(arrayItemType)) {
                            // Recursive array: array<$/data> → Array<ViewState>
                            if (!arrayItemType.resolvedType) {
                                throw new Error(
                                    `Recursive type not resolved: ${arrayItemType.referencePath}`,
                                );
                            }
                            return `  ${prop}: Array<${arrayItemType.resolvedType.name}>`;
                        } else {
                            throw new Error('not implemented yet');
                            // todo implement array of array or array of primitive
                        }
                    } else if (isAtomicType(childType)) {
                        return `  ${prop}: ${childType.name}`;
                    } else if (isPromiseType(childType)) {
                        let promiseItemType = childType.itemType;
                        if (isAtomicType(promiseItemType))
                            return `  ${prop}: Promise<${promiseItemType.name}>`;
                        else if (isObjectType(promiseItemType)) {
                            childInterfaces.push(renderInterface(promiseItemType));
                            return `  ${prop}: Promise<${promiseItemType.name}>`;
                        } else if (
                            isArrayType(promiseItemType) &&
                            isObjectType(promiseItemType.itemType)
                        ) {
                            childInterfaces.push(renderInterface(promiseItemType.itemType));
                            return `  ${prop}: Promise<Array<${promiseItemType.itemType.name}>>`;
                        }
                    } else if (isEnumType(childType)) {
                        let genEnum = `export enum ${childType.name} {\n${childType.values
                            .map((_) => '  ' + _)
                            .join(',\n')}\n}`;
                        childInterfaces.push(genEnum);
                        return `  ${prop}: ${childType.name}`;
                    } else if (isRecursiveType(childType)) {
                        // Recursive reference
                        if (!childType.resolvedType) {
                            throw new Error(
                                `Recursive type not resolved: ${childType.referencePath}`,
                            );
                        }
                        // Arrays don't need | null since they can be empty []
                        // Only non-array types get | null (e.g., single optional child: $/data → ViewState | null)
                        const nullSuffix = isArrayType(childType.resolvedType) ? '' : ' | null';
                        return `  ${prop}: ${childType.resolvedType.name}${nullSuffix}`;
                    } else throw new Error(`unknown type ${childType.name}, ${childType.kind}`);
                })
                .join(',\n');
            genInterface += '\n}';
        }
    }
    return [...childInterfaces, genInterface].join('\n\n');
}

export function generateTypes(types: JayType): string {
    return renderInterface(types);
}

/** Imports the generated ViewState types need from the runtime (`HtmlContent`, DL#261). */
export function typeImports(types: JayType): Imports {
    return typeUsesHtmlContent(types) ? Imports.for(Import.htmlContent) : Imports.none();
}
