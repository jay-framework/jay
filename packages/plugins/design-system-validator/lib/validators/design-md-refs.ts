import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ProjectValidatorFn, ProjectValidationFinding } from '@jay-framework/compiler-shared';
import { findAllDesignMdFiles } from '../design-md-files.js';
import { parseDesignMd, type DesignRefProblem } from '../parse-design-md.js';

const REASON: Record<DesignRefProblem['reason'], string> = {
    unknown: 'points to no token',
    cycle: 'is part of a reference cycle',
    group: 'points to a group or composite token (only components may reference composite tokens)',
};

/**
 * DL#271: `{path.to.token}` references in every DESIGN.md must resolve (spec linter `broken-ref`).
 * Runs once per project so a broken reference is reported once, against its DESIGN.md — not on every
 * page that uses it. A frontmatter that doesn't parse is reported too (the editor and catalog skip it).
 */
export const validateDesignMdRefs: ProjectValidatorFn = ({ projectRoot }) => {
    const findings: ProjectValidationFinding[] = [];
    for (const absolute of findAllDesignMdFiles(projectRoot)) {
        const file = path.relative(projectRoot, absolute);
        let problems: DesignRefProblem[];
        try {
            problems = parseDesignMd(fs.readFileSync(absolute, 'utf-8'))?.refProblems ?? [];
        } catch (error) {
            const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
            findings.push({
                severity: 'error',
                file,
                message: `DS-DESIGN-MD-INVALID: the frontmatter is not valid YAML (${reason})`,
                suggestion:
                    'Fix the YAML, or replace the file from the Design themes settings page.',
            });
            continue;
        }
        for (const problem of problems) {
            findings.push({
                severity: 'error',
                file,
                message: `DS-REF-BROKEN: ${problem.path} uses ${problem.ref}, which ${REASON[problem.reason]}`,
                suggestion:
                    problem.reason === 'group'
                        ? `Reference a single token inside the group, e.g. ${problem.ref.replace('}', '.<name>}')}.`
                        : 'Point the reference at an existing token, or use a literal value.',
            });
        }
    }
    return findings;
};
