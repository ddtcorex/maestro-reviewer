// Tests simulate the CI job environment; a test that needs SOURCE_PROJECT_ID unset deletes it.
process.env.SOURCE_PROJECT_ID ??= '1'
