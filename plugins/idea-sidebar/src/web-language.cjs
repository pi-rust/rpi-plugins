'use strict';
// A single OpenIDEA tool invocation serves one language family over stdio.
// Only operate on editor buffers. Never resolve project imports or schema URLs.
const {createConnection, TextDocuments, TextDocumentSyncKind} = require('vscode-languageserver/node');
const {TextDocument} = require('vscode-languageserver-textdocument');
const limit = 1024 * 1024;

function language(kind) {
  switch (kind) {
    case 'postgres': return require('./postgres-language.cjs');
    case 'html': {
      const service = require('vscode-html-languageservice').getLanguageService();
      return {service, parse: service.parseHTMLDocument, triggers: ['<', '/', ' ', '=', '"', "'"]};
    }
    case 'css': {
      const css = require('vscode-css-languageservice');
      // OpenIDEA routes CSS, SCSS and Less through the same executable.
      const instances = new Map();
      function select(doc) {
        const factory = doc.languageId === 'scss' ? css.getSCSSLanguageService :
          doc.languageId === 'less' ? css.getLESSLanguageService : css.getCSSLanguageService;
        if (!instances.has(factory)) instances.set(factory, factory());
        return instances.get(factory);
      }
      const invoke = method => (doc, ...args) => select(doc)[method](doc, ...args);
      return {
        service: {doComplete: invoke('doComplete'), doHover: invoke('doHover'),
          findDocumentSymbols: invoke('findDocumentSymbols')},
        parse: invoke('parseStylesheet'), triggers: [':', ' ', '-'], validate: invoke('doValidation'),
      };
    }
    case 'json': {
      const service = require('vscode-json-languageservice').getLanguageService({});
      service.configure({validate: true, allowComments: false});
      return {service, parse: service.parseJSONDocument, triggers: ['"', ':'],
        validate: (doc, tree) => service.doValidation(doc, tree, {
          comments: doc.languageId === 'jsonc' ? 'ignore' : 'error',
          trailingCommas: doc.languageId === 'jsonc' ? 'ignore' : 'error',
          schemaRequest: 'ignore', schemaValidation: 'ignore',
        })};
    }
    default: throw new Error('Unknown web language command');
  }
}

function serve(kind) {
  const {service, parse, triggers, validate, maxBytes = limit} = language(kind);
  const connection = createConnection(process.stdin, process.stdout);
  const documents = new TextDocuments(TextDocument);
  const pending = new Map();
  const fits = doc => Buffer.byteLength(doc.getText(), 'utf8') <= maxBytes;
  const current = (doc, version) => documents.get(doc.uri) === doc && doc.version === version;
  connection.onInitialize(() => ({capabilities: {
    textDocumentSync: TextDocumentSyncKind.Incremental,
    completionProvider: {triggerCharacters: triggers},
    hoverProvider: !!service.doHover, documentSymbolProvider: !!service.findDocumentSymbols,
  }}));

  function request(handler) {
    return async ({textDocument, position}, token) => {
      const doc = documents.get(textDocument.uri);
      if (!doc || !fits(doc) || token.isCancellationRequested) return null;
      const version = doc.version;
      const reply = await handler(doc, position, parse(doc));
      return current(doc, version) && !token.isCancellationRequested ? reply : null;
    };
  }
  connection.onCompletion(request(service.doComplete));
  if (service.doHover) connection.onHover(request(service.doHover));
  if (service.findDocumentSymbols) {
    connection.onDocumentSymbol(request((doc, _, tree) => service.findDocumentSymbols(doc, tree)));
  }
  if (validate) {
    const cancel = uri => {
      clearTimeout(pending.get(uri));
      pending.delete(uri);
    };
    documents.onDidClose(({document: {uri}}) => {
      cancel(uri);
      connection.sendDiagnostics({uri, diagnostics: []});
    });
    documents.onDidChangeContent(({document: doc}) => {
      const {uri, version} = doc;
      cancel(uri);
      pending.set(uri, setTimeout(async () => {
        pending.delete(uri);
        if (!current(doc, version)) return;
        let diagnostics = [];
        try {
          if (fits(doc)) diagnostics = await validate(doc, parse(doc));
        } catch {
          // Discard outdated markers without forwarding document text or exceptions.
        }
        if (current(doc, version)) connection.sendDiagnostics({uri, version, diagnostics: diagnostics.slice(0, 200)});
      }, 120));
    });
    connection.onShutdown(() => {
      for (const uri of pending.keys()) cancel(uri);
    });
  }
  documents.listen(connection);
  connection.listen();
}

serve(process.argv[2]);
