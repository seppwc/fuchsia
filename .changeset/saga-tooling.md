---
"@onacea/cli": minor
"@onacea/compiler": minor
"onaceajs": minor
---

Add `onacea new saga <context>/<name>` and `onacea new step <context>/<saga>/<name>`, and check sagas.

- The new `saga-steps` rule requires a saga to list exactly the steps in its `steps/` folder.
- `single-save`, `checked-action-result`, and `use-factory` also check the `run()`, `undo()`, and `onFailed()` of sagas. `thin-run` checks `run()`, `waitFor()`, and `initialState()`.
- Adds `ContextLayout.parseStepPath()`.
