# AI assistants

IdeaBlade Validation is newer than what AI models were trained on. An AI coding assistant asked to
use it has nothing to remember, so it guesses: options and validators that sound right but don't
exist, metadata in the shape of some other library, or expressions with JavaScript syntax that the
[expression language](expressions.md) doesn't have.

## IdeaBlade docs

[IdeaBlade docs](https://github.com/Breeze/ideablade-docs), from the team behind this library, is
an MCP server that gives the assistant the current documentation. It has:

- this site: the guides, and the API references of the npm and the NuGet package
- the library's code and tests, in TypeScript and C#
- the [metadata editor](https://github.com/Breeze/ideablade-validation-editor)'s docs and code
- the [TempHire](https://github.com/Breeze/temphire.angular) sample apps, in Angular and React with
  a shared .NET server, which show the library in a real application
- [Breeze 3](https://breeze.github.io/breeze-client-v3/), client and server, for apps that use the
  [Breeze integration](breeze.md)

A search returns a few short passages, each with its source and a link, rather than whole pages or
files, so the assistant's context stays free for your own code. In the sources with code, it can
search the code too, and gets a few functions with their file and lines.

You run the server yourself. One Docker container holds it, its database and a local model that
makes the embeddings, so your assistant's questions stay on your machine. The exception is the
optional reranking, which sends a question and its candidate passages to Claude for better results.
MCP clients sign in with OAuth. A skill for [Claude Code](https://claude.com/claude-code) tells it
to look things up before it writes code with the library.

## Set it up with Claude Code

If you already set it up for Breeze, there is nothing more to do: the same server covers both.

1. **Run the server.** Follow
   [Run it in Docker](https://github.com/Breeze/ideablade-docs#run-it-in-docker) in its README. On
   its first start it downloads the documentation ready to search, and from then on it updates
   itself once a week.

2. **Add the MCP server** to Claude Code, for every project:

   ```bash
   claude mcp add --transport http --scope user ideablade-docs http://localhost:5280/mcp
   ```

   Start a new session, run `/mcp`, choose `ideablade-docs` and sign in.

3. **Install the skill**, which comes as a plugin:

   ```bash
   claude plugin marketplace add Breeze/ideablade-docs
   claude plugin install ideablade-docs@ideablade-docs
   ```

   Then start a new session. Without the skill, Claude has the tools but often answers from memory
   anyway.

The README covers the rest: installing the skill for a whole team, adding sources, reranking, and
[the tools](https://github.com/Breeze/ideablade-docs#the-tools) the assistant gets.
