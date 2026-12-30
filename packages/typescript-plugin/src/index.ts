import { dirname } from "node:path";
import type ts from "typescript";
import { EditorDiagnostics } from "./editor-diagnostics";

/** Shows the problems that `fuchsia check` finds in editors that use the language server of TypeScript. */
export default function init({
  typescript,
}: {
  readonly typescript: typeof ts;
}): ts.server.PluginModule {
  return {
    create({ languageService, project }) {
      // Other projects are guessed by the editor, and have no root folder.
      if (project.projectKind !== typescript.server.ProjectKind.Configured) {
        return languageService;
      }
      const projectRoot = dirname(project.getProjectName());
      const editorDiagnostics = new EditorDiagnostics(typescript, projectRoot);
      return {
        ...languageService,
        getSemanticDiagnostics: (fileName) => [
          ...languageService.getSemanticDiagnostics(fileName),
          ...editorDiagnostics.find(fileName, languageService.getProgram()),
        ],
      };
    },
  };
}
