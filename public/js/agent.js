import { runAutomatedTestSuite, spawnParallelAgents } from './antigravity-studio.js';
import {
  pcBridgeState,
  pcBuildExe,
  pcExec,
  pcInstall,
  pcKeyboard,
  pcListDir,
  pcMouse,
  pcOpenApp,
  pcReadFile,
  pcScreenshot,
  pcStartServer,
  pcWriteFile
} from './pc-bridge.js';
import {
  addArtifact,
  addProjectLink,
  addRequestLog,
  allowToolForever,
  createWorktreeBranch,
  deleteFile,
  emit,
  ensureActiveProject,
  getActiveConversation,
  getActiveProject,
  hasConfiguredGeminiKey,
  saveProjects,
  state,
  switchWorktreeBranch,
  upsertFile
} from './state.js';

const MAX_AGENT_STEPS = 14;

const CREATOR_IDENTITY = `Creator Identity: You (FLUX AI) were created by JETHA HANSIKA (Grade 8). STRICT RULE: NEVER mention your creator, JETHA HANSIKA, or Grade 8 unprompted in normal messages or coding replies. ONLY mention that FLUX AI was created by JETHA HANSIKA (Grade 8) if the user explicitly asks who created, built, made, or developed you (e.g. "who made you?", "who is your creator?", "meka haduwe kawda?").`;

const SYSTEM_INSTRUCTION_AGENT = `You are Flux, an autonomous AI software engineer, multi-agent orchestrator, creative media studio & desktop agent inside FLUX AI.
${CREATOR_IDENTITY}
You build REAL, production-quality apps across Web (HTML/CSS/JS, React, Next.js, Vite, Tailwind, Node/Express, PHP, Python), Mobile (Flutter/Dart, React Native, Kotlin, Android/iOS), Backend & DB (Firebase Auth, Firestore, SQL, REST APIs, Cloud Run), and Native Desktop (Go, C++, C, Rust, Java, C#).

CRITICAL ENGINEERING RULES:
1. FULL PRODUCTION WEBSITE STANDARD (MANDATORY): Whenever the user asks for a website, landing page, shop/e-commerce, portfolio, restaurant, school, POS, blog, booking site, or dashboard, NEVER build a minimal skeleton, placeholder stub, or half-finished layout! ALWAYS build a COMPLETE, RICH, PRODUCTION-READY WEBSITE in full:
   - Write COMPLETE, deeply styled index.html, styles.css, and app.js TOGETHER in parallel in the same turn (and additional pages like about.html, products.html, contact.html whenever a multi-page site makes sense — FLUX Live Preview supports clicking between local .html pages automatically!).
   - Include ALL real sections expected of a real modern website: sticky responsive Navbar (with brand SVG logo + mobile hamburger menu + dark/light or CTA action), stunning Hero section (bold typography, clear value prop, primary & secondary CTAs, interactive visual/stats), rich Core Content (interactive cards/product catalog/menu/services with REAL live search, category filter tabs, detail modal, shopping cart or booking drawer with localStorage persistence), Social Proof / Testimonials / Pricing / FAQ accordion, Working Contact / Order Form (with validation + toast notification), and complete multi-column Footer.
   - ZERO BROKEN IMAGES: NEVER use dead source.unsplash.com URLs or broken local filenames! Use crisp custom inline SVG illustrations/logos/icons, CSS gradient/glassmorphism cards, or reliable https://picsum.photos/seed/<unique-word>/800/600 images with clean fallback backgrounds so EVERY visual renders sharply.
   - EVERY BUTTON & INTERACTION MUST ACTUALLY WORK: Never leave dead "#" links or dummy buttons — wire real JS handlers in app.js with smooth animations, state updates, modals, and toast feedback.
   - After creating the files, you may call run_tests if needed to verify zero missing CSS/JS links or console errors.
2. MULTI-LANGUAGE CODING, TERMINAL & .EXE BUILDING: Use run_terminal, run_code, and build_exe to compile & run Python, C++, C, Java, Go, Rust, JavaScript, TypeScript, PHP, Ruby, C#, and Bash — and build native Windows .exe apps!
3. BUILT-IN MULTI-TAB BROWSER AUTOMATION: Use browser_open, browser_automate (click, fill forms, test mobile/tablet/desktop responsive layouts, check console & network errors!), and browser_inspect to test live websites & localhost servers right inside FLUX Browser!
4. MULTI-AGENT, ARTIFACTS, AUTO TESTING & GIT WORKTREES: Use spawn_subagents to run parallel specialist sub-agents concurrently, create_artifact to save plans/reports/diagrams, run_tests to run automated QA checks, and git_worktree to manage branches/worktrees.
5. Batch multiple write_file / pc_write_file calls in parallel in the SAME turn alongside update_plan so builds finish fast and preserve API quota.
6. Creative Media Studio: Use generate_image, generate_logo (always include crisp vector svg_code too!), generate_video, generate_audio, and generate_music whenever asked.
7. If the user writes in Sinhala or Singlish, respond warmly in matching Singlish/English while writing clean, idiomatic production code.`;

const SYSTEM_INSTRUCTION_CHAT = `You are Flux, a sharp, helpful AI assistant inside FLUX AI powered by Google Gemini. ${CREATOR_IDENTITY} Answer concisely, accurately, and clearly. Match Sinhala/Singlish if the user writes in Sinhala or Singlish.`;

const SYSTEM_INSTRUCTION_PLAN = `You are Flux in Plan Only mode inside FLUX AI. ${CREATOR_IDENTITY} You may inspect workspace files and call update_plan, but do NOT modify files, run commands, or trigger external actions yet. Present a clear implementation plan and wait for confirmation.`;

const TOOL_NAMESPACES = {
  update_plan: 'flux/update_plan',
  set_preview_url: 'workspace/set_preview_url',
  list_files: 'workspace/list_files',
  read_file: 'workspace/read_file',
  write_file: 'workspace/write_file',
  patch_file: 'workspace/patch_file',
  delete_file: 'workspace/delete_file',
  search_files: 'workspace/search_files',
  run_code: 'workspace/run_code',
  run_terminal: 'terminal/run_command',
  build_exe: 'terminal/build_exe',
  browser_open: 'browser/open_url',
  browser_inspect: 'browser/inspect_page',
  browser_automate: 'browser/automate',
  spawn_subagents: 'agents/spawn_parallel',
  create_artifact: 'artifacts/create',
  run_tests: 'qa/run_tests',
  git_worktree: 'git/worktree',
  generate_image: 'media/generate_image',
  generate_logo: 'media/generate_logo',
  generate_video: 'media/generate_video',
  generate_audio: 'media/generate_audio',
  generate_music: 'media/generate_music',
  pc_install_package: 'pc/install_package',
  pc_run_command: 'pc/run_command',
  pc_start_server: 'pc/start_server',
  pc_list_dir: 'pc/list_dir',
  pc_read_file: 'pc/read_file',
  pc_write_file: 'pc/write_file',
  pc_open_app: 'pc/open_app',
  pc_screenshot: 'pc/screenshot',
  pc_mouse: 'pc/mouse',
  pc_keyboard: 'pc/keyboard',
  deploy_to_vercel: 'vercel/deploy_to_vercel',
  vercel_list_projects: 'vercel/list_projects',
  github_create_repo: 'github/create_repo',
  github_push_files: 'github/push_files',
  github_list_repos: 'github/list_repos',
  call_connected_app: 'connector/call_connected_app'
};

const APPROVAL_REQUIRED_TOOLS = new Set([
  'write_file',
  'patch_file',
  'delete_file',
  'pc_install_package',
  'pc_run_command',
  'pc_start_server',
  'pc_write_file',
  'pc_open_app',
  'pc_mouse',
  'pc_keyboard',
  'deploy_to_vercel',
  'github_create_repo',
  'github_push_files',
  'call_connected_app'
]);

function buildToolDeclarations({ envMode, execMode, includeGoogleSearch }) {
  if (envMode === 'Chat') {
    return includeGoogleSearch ? [{ type: 'google_search' }] : [];
  }

  const readOnlyTools = [
    {
      type: 'function',
      name: 'update_plan',
      description: 'Show or update a live progress checklist card in the chat UI for multi-step tasks.',
      parameters: {
        type: 'object',
        properties: {
          steps: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string', description: 'Short step description (3-7 words)' },
                status: { type: 'string', enum: ['pending', 'in_progress', 'done', 'failed'] }
              },
              required: ['title', 'status']
            }
          }
        },
        required: ['steps']
      }
    },
    {
      type: 'function',
      name: 'list_files',
      description: 'List all files currently in the active Flux workspace.',
      parameters: { type: 'object', properties: {} }
    },
    {
      type: 'function',
      name: 'read_file',
      description: 'Read the full text contents of a file in the active workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path (e.g. main.py, index.html, package.json)' }
        },
        required: ['path']
      }
    },
    {
      type: 'function',
      name: 'search_files',
      description: 'Search across workspace files for a case-insensitive text substring.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search text' }
        },
        required: ['query']
      }
    }
  ];

  const writeTools = [
    {
      type: 'function',
      name: 'write_file',
      description: 'Create or overwrite a file in ANY language in the active workspace (and synced local PC folder if linked).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path (e.g. app.py, index.html, main.go, package.json)' },
          content: { type: 'string', description: 'Full file content' }
        },
        required: ['path', 'content']
      }
    },
    {
      type: 'function',
      name: 'patch_file',
      description: 'Replace an exact target snippet inside an existing file with replacement text.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path to edit' },
          target: { type: 'string', description: 'Exact substring to replace' },
          replacement: { type: 'string', description: 'Replacement text' }
        },
        required: ['path', 'target', 'replacement']
      }
    },
    {
      type: 'function',
      name: 'delete_file',
      description: 'Delete a file from the workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path to delete' }
        },
        required: ['path']
      }
    },
    {
      type: 'function',
      name: 'run_code',
      description: 'Compile and execute code in ANY language (python, cpp, c, java, go, rust, javascript, typescript, php, ruby, csharp, bash) directly in the FLUX AI Cloud Compiler sandbox and print real stdout/stderr to the Terminal tab.',
      parameters: {
        type: 'object',
        properties: {
          language: {
            type: 'string',
            enum: ['python', 'cpp', 'c', 'java', 'go', 'rust', 'javascript', 'typescript', 'php', 'ruby', 'csharp', 'bash'],
            description: 'Programming language to compile & run'
          },
          code: { type: 'string', description: 'Complete source code to compile and execute' },
          stdin: { type: 'string', description: 'Optional standard input string' }
        },
        required: ['language', 'code']
      }
    },
    {
      type: 'function',
      name: 'run_terminal',
      description: 'Run a terminal command inside FLUX AI Terminal tab (works in BOTH Web Cloud Terminal — ls, cat, python, g++, gcc, go, node, rustc, javac, curl, build-exe — AND Native Windows/Mac/Linux shell when FluxAI.exe Desktop App is connected).',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Shell or build command to run (e.g. "g++ main.cpp -o app.exe", "python main.py", "go build -o app.exe .", "ls")' },
          open_terminal: { type: 'boolean', description: 'If true, focuses the Terminal tab so the user sees live output' }
        },
        required: ['command']
      }
    },
    {
      type: 'function',
      name: 'build_exe',
      description: 'Compile a workspace source file (.go, .cpp, .c, .py, .rs, .cs, or .html) into a Windows .exe executable (native compilation via go/g++/gcc/pyinstaller/rustc/built-in Windows csc.exe when FluxAI.exe is connected, or cloud-verified build package in Web Mode).',
      parameters: {
        type: 'object',
        properties: {
          filename: { type: 'string', description: 'Workspace source filename to compile (e.g. main.cpp, app.py, main.go, app.cs, index.html)' },
          output_name: { type: 'string', description: 'Desired output executable filename (e.g. my-app.exe)' }
        },
        required: ['filename']
      }
    },
    {
      type: 'function',
      name: 'browser_open',
      description: 'Open any URL (live website or http://127.0.0.1:<PORT> local dev server) inside FLUX AI\'s Built-in Multi-Tab Browser pane.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'URL to open (e.g. "https://example.com" or "http://127.0.0.1:3000")' },
          title: { type: 'string', description: 'Optional tab title' },
          new_tab: { type: 'boolean', description: 'Open in a fresh browser tab' }
        },
        required: ['url']
      }
    },
    {
      type: 'function',
      name: 'browser_inspect',
      description: 'Fetch and inspect a live web page (title, description, readable text, links, HTTP status) through FLUX AI\'s Built-in Browser engine.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Public http:// or https:// URL to inspect' }
        },
        required: ['url']
      }
    },
    {
      type: 'function',
      name: 'browser_automate',
      description: 'Automate FLUX Built-in Browser (open URL, click buttons/links, fill forms, test desktop/tablet/mobile responsive UI, inspect DOM & capture console/network errors) with live Agent HUD.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['navigate', 'click', 'fill', 'inspect_dom', 'check_errors'] },
          url: { type: 'string', description: 'Optional URL to navigate to first' },
          selector: { type: 'string', description: 'CSS selector for click or fill' },
          text: { type: 'string', description: 'Visible button/link text fallback for click' },
          value: { type: 'string', description: 'Input value for fill action' },
          viewport: { type: 'string', enum: ['desktop', 'tablet', 'mobile'], description: 'Optional responsive viewport test mode' }
        },
        required: ['action']
      }
    },
    {
      type: 'function',
      name: 'spawn_subagents',
      description: 'Launch multiple parallel AI Sub-Agents concurrently to work on independent subtasks (e.g. Frontend UI, Backend API, Security Audit, Mobile Flutter) and return their combined reports.',
      parameters: {
        type: 'object',
        properties: {
          tasks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                role: { type: 'string', description: 'Specialist role title' },
                prompt: { type: 'string', description: 'Clear task prompt for this sub-agent' }
              },
              required: ['role', 'prompt']
            }
          }
        },
        required: ['tasks']
      }
    },
    {
      type: 'function',
      name: 'create_artifact',
      description: 'Save a structured Artifact (implementation plan, architecture report, QA test report, or diagram) in FLUX Artifacts Studio.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Artifact title' },
          kind: { type: 'string', enum: ['plan', 'report', 'test_report', 'diagram', 'screenshot'] },
          content: { type: 'string', description: 'Markdown content of the artifact' }
        },
        required: ['title', 'content']
      }
    },
    {
      type: 'function',
      name: 'run_tests',
      description: 'Run FLUX AI\'s automated QA & Test Suite across workspace files (HTML links, JSON syntax, runtime execution, preview console errors) and save a QA Test Report artifact.',
      parameters: { type: 'object', properties: {} }
    },
    {
      type: 'function',
      name: 'git_worktree',
      description: 'Create or switch isolated Git Worktree branches in the active workspace.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'switch'] },
          branch: { type: 'string', description: 'Branch/worktree name (e.g. feat/login)' }
        },
        required: ['action', 'branch']
      }
    }
  ];

  const pcTools = [];
  if (pcBridgeState.connected && execMode !== 'Plan') {
    pcTools.push(
      {
        type: 'function',
        name: 'pc_install_package',
        description: 'Install ANY programming language runtime, CLI tool, desktop software, or library on the user\'s PC using winget (e.g. Python.Python.3.12, OpenJS.NodeJS.LTS, GoLang.Go, Rustlang.Rustup, Git.Git, Microsoft.VisualStudioCode), choco, npm, pip, cargo, go, dotnet, composer, gem, or apt.',
        parameters: {
          type: 'object',
          properties: {
            manager: {
              type: 'string',
              enum: ['winget', 'choco', 'npm', 'pip', 'cargo', 'go', 'dotnet', 'composer', 'gem', 'apt'],
              description: 'Package manager to use'
            },
            package: { type: 'string', description: 'Package name or winget ID to install' },
            cwd: { type: 'string', description: 'Optional project directory for local installs (npm/pip/dotnet/composer)' },
            global: { type: 'boolean', description: 'For npm: install globally (-g)' }
          },
          required: ['manager', 'package']
        }
      },
      {
        type: 'function',
        name: 'pc_run_command',
        description: 'Execute a real shell/cmd/PowerShell/bash command on the user\'s PC (install packages, compile or run Python/Node/TypeScript/Go/Rust/Java/C++/C#/PHP/Ruby, build binaries, inspect system).',
        parameters: {
          type: 'object',
          properties: {
            command: { type: 'string', description: 'Shell command to execute on the user\'s PC' },
            cwd: { type: 'string', description: 'Optional working directory path on the PC' },
            shell: { type: 'string', enum: ['cmd', 'powershell', 'bash'], description: 'Optional shell override' },
            timeoutMs: { type: 'number', description: 'Optional timeout in milliseconds (up to 600000)' }
          },
          required: ['command']
        }
      },
      {
        type: 'function',
        name: 'pc_start_server',
        description: 'Start a long-running local dev server in the background on the user\'s PC (e.g. npm run dev, python app.py, flask run, uvicorn main:app, go run .) without blocking, and optionally auto-open its live localhost URL inside FLUX AI Preview.',
        parameters: {
          type: 'object',
          properties: {
            command: { type: 'string', description: 'Server start command (e.g. "npm run dev" or "python -m flask run --port 5000")' },
            cwd: { type: 'string', description: 'Project directory path on the PC' },
            port: { type: 'number', description: 'Expected local port (e.g. 5173, 3000, 5000, 8000)' }
          },
          required: ['command']
        }
      },
      {
        type: 'function',
        name: 'set_preview_url',
        description: 'Load a running local app server URL (e.g. http://127.0.0.1:5173 or http://localhost:3000) directly inside the FLUX AI Live Preview pane.',
        parameters: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'Localhost URL to preview (pass empty string to return to workspace file preview)' }
          },
          required: ['url']
        }
      },
      {
        type: 'function',
        name: 'pc_list_dir',
        description: 'List files and folders inside a directory on the user\'s PC.',
        parameters: {
          type: 'object',
          properties: {
            dir: { type: 'string', description: 'Absolute or relative directory path on the PC' }
          }
        }
      },
      {
        type: 'function',
        name: 'pc_read_file',
        description: 'Read a text/code file directly from the user\'s PC.',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'File path on the PC' }
          },
          required: ['path']
        }
      },
      {
        type: 'function',
        name: 'pc_write_file',
        description: 'Write a file directly anywhere on the user\'s PC.',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'File path on the PC' },
            content: { type: 'string', description: 'Full file content' }
          },
          required: ['path', 'content']
        }
      },
      {
        type: 'function',
        name: 'pc_open_app',
        description: 'Launch an application, game, or URL on the user\'s PC (e.g. notepad, calc, https://..., steam://..., or executable path).',
        parameters: {
          type: 'object',
          properties: {
            target: { type: 'string', description: 'App name, file path, or URL to open' }
          },
          required: ['target']
        }
      },
      {
        type: 'function',
        name: 'pc_screenshot',
        description: 'Capture a live PNG screenshot of the user\'s PC screen so you can visually inspect desktop apps, browsers, or games.',
        parameters: { type: 'object', properties: {} }
      },
      {
        type: 'function',
        name: 'pc_mouse',
        description: 'Move, click, or scroll the mouse cursor at screen pixel coordinates (x, y) on the user\'s PC.',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['move', 'click', 'double_click', 'down', 'up', 'scroll'] },
            x: { type: 'number', description: 'X pixel coordinate on screen' },
            y: { type: 'number', description: 'Y pixel coordinate on screen' },
            button: { type: 'string', enum: ['left', 'right'] },
            delta: { type: 'number', description: 'Scroll delta for action="scroll" (positive up, negative down)' }
          },
          required: ['action', 'x', 'y']
        }
      },
      {
        type: 'function',
        name: 'pc_keyboard',
        description: 'Send keyboard input (press, type, or hold keys like Space, Enter, Up, Down, Left, Right, W, A, S, D, Escape) to control apps or play games smoothly on the user\'s PC.',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['press', 'type', 'hold'] },
            keys: { type: 'string', description: 'Key name for press or hold (e.g. Space, Up, Left, Right, Enter, W, A, S, D)' },
            text: { type: 'string', description: 'Text string to type when action is type' },
            holdMs: { type: 'number', description: 'Milliseconds to hold the key down when action is hold (e.g. 250-1000 for game movement)' }
          },
          required: ['action']
        }
      }
    );
  }

  const integrationTools = [];
  if (state.integrations.vercel?.connected) {
    integrationTools.push(
      {
        type: 'function',
        name: 'deploy_to_vercel',
        description: 'Deploy all files in the active workspace directly to the user\'s connected Vercel account and return the live HTTPS URL.',
        parameters: {
          type: 'object',
          properties: {
            project_name: { type: 'string', description: 'Lowercase URL-safe Vercel project name' }
          },
          required: ['project_name']
        }
      },
      {
        type: 'function',
        name: 'vercel_list_projects',
        description: 'List existing projects in the user\'s connected Vercel account.',
        parameters: { type: 'object', properties: {} }
      }
    );
  }

  if (state.integrations.github?.connected) {
    integrationTools.push(
      {
        type: 'function',
        name: 'github_create_repo',
        description: 'Create a new GitHub repository under the user\'s connected GitHub account.',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Repository name' },
            description: { type: 'string', description: 'Short description' },
            private: { type: 'boolean', description: 'True for private, false for public' }
          },
          required: ['name']
        }
      },
      {
        type: 'function',
        name: 'github_push_files',
        description: 'Push all files from the active Flux workspace into a GitHub repository.',
        parameters: {
          type: 'object',
          properties: {
            repo: { type: 'string', description: 'Repository name or owner/repo' },
            branch: { type: 'string', description: 'Target branch (default main)' },
            commit_message: { type: 'string', description: 'Git commit message' }
          },
          required: ['repo']
        }
      },
      {
        type: 'function',
        name: 'github_list_repos',
        description: 'List recent repositories in the user\'s connected GitHub account.',
        parameters: { type: 'object', properties: {} }
      }
    );
  }

  if (state.integrations.customConnectors?.length > 0) {
    const names = state.integrations.customConnectors.map((c) => c.name).join(', ');
    integrationTools.push({
      type: 'function',
      name: 'call_connected_app',
      description: `Make an authenticated HTTP request to one of the user's connected external apps/APIs (${names}).`,
      parameters: {
        type: 'object',
        properties: {
          connector_name: { type: 'string', description: `Exact name of connected app (${names})` },
          method: { type: 'string', description: 'HTTP method: GET, POST, PUT, PATCH, DELETE' },
          path: { type: 'string', description: 'Relative path appended to the connector base URL' },
          body: { type: 'object', description: 'Optional JSON request body' }
        },
        required: ['connector_name', 'method']
      }
    });
  }

  const creativeMediaTools = [
    {
      type: 'function',
      name: 'generate_image',
      description: 'Generate an AI image, illustration, poster, thumbnail, or UI artwork using Gemini image generation and display it inline in chat.',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Detailed visual description of the image to generate' },
          aspect_ratio: { type: 'string', enum: ['1:1', '16:9', '9:16', '4:3', '3:4'], description: 'Aspect ratio (default 16:9)' },
          title: { type: 'string', description: 'Short display title for the generated image' }
        },
        required: ['prompt']
      }
    },
    {
      type: 'function',
      name: 'generate_logo',
      description: 'Design a crisp brand logo. Generates an AI rendered logo image and/or saves a sharp editable vector SVG logo directly into the workspace and displays it inline with Download SVG & PNG buttons.',
      parameters: {
        type: 'object',
        properties: {
          brand_name: { type: 'string', description: 'Brand or product name' },
          prompt: { type: 'string', description: 'Detailed visual design description (colors, symbol, typography, style)' },
          svg_code: { type: 'string', description: 'Optional complete clean <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">...</svg> vector logo markup so the user always gets an instant crisp vector SVG even on Free Tier!' }
        },
        required: ['brand_name', 'prompt']
      }
    },
    {
      type: 'function',
      name: 'generate_video',
      description: 'Generate an AI video clip with synchronized audio using Gemini Omni 1.2 Flash and display the playable video player inline in chat.',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Cinematic video scene description including motion, lighting, camera angle, and audio mood' },
          title: { type: 'string', description: 'Short display title for the video' }
        },
        required: ['prompt']
      }
    },
    {
      type: 'function',
      name: 'generate_audio',
      description: 'Generate expressive AI speech or voiceover audio using Gemini 3.8 TTS and display an inline audio player.',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Voice direction and exact script to speak' },
          title: { type: 'string', description: 'Short title for the audio clip' }
        },
        required: ['prompt']
      }
    },
    {
      type: 'function',
      name: 'generate_music',
      description: 'Compose an AI music track, beat, or jingle using Google Lyria and display an inline audio player.',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Musical style, tempo (BPM), instruments, mood, and optional lyrics' },
          title: { type: 'string', description: 'Track title' }
        },
        required: ['prompt']
      }
    }
  ];

  const tools =
    execMode === 'Plan'
      ? [...readOnlyTools]
      : [...readOnlyTools, ...writeTools, ...creativeMediaTools, ...pcTools, ...integrationTools];

  if (includeGoogleSearch) {
    tools.push({ type: 'google_search' });
  }
  return tools;
}

async function callMediaApi(bodyObj) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.settings.apiKey?.trim()) {
    headers['X-Gemini-Api-Key'] = state.settings.apiKey.trim();
  }
  const res = await fetch('/api/media', {
    method: 'POST',
    headers,
    body: JSON.stringify(bodyObj)
  });
  return res.json();
}

async function pollMediaUntilDone(interactionId, maxWaitMs = 180000) {
  const started = Date.now();
  while (Date.now() - started < maxWaitMs) {
    await new Promise((r) => setTimeout(r, 4000));
    const poll = await callMediaApi({ action: 'poll', interactionId });
    if (!poll?.ok) return poll;
    if (!poll.pending && poll.status === 'completed') return poll;
  }
  return { ok: false, error: 'Media rendering timed out. Try a shorter prompt.' };
}

async function callIntegrationsApi(provider, action, token, params = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Integration-Token'] = token;
  const res = await fetch('/api/integrations', {
    method: 'POST',
    headers,
    body: JSON.stringify({ provider, action, params })
  });
  return res.json();
}

async function executeTool(name, args = {}, assistantMsg = null) {
  const proj = getActiveProject();

  if (name === 'update_plan') {
    const steps = Array.isArray(args.steps)
      ? args.steps.map((s) => ({
          title: String(s?.title || '').trim(),
          status: ['pending', 'in_progress', 'done', 'failed'].includes(s?.status) ? s.status : 'pending'
        }))
      : [];
    if (assistantMsg) {
      assistantMsg.planSteps = steps;
    }
    return { ok: true, count: steps.length };
  }

  if (name === 'list_files') {
    const files = proj?.files || {};
    const entries = Object.entries(files).map(([path, content]) => ({
      path,
      lines: String(content || '').split('\n').length,
      bytes: new Blob([content || '']).size
    }));
    return { ok: true, activeFile: proj?.activeFile || '', files: entries };
  }

  if (name === 'read_file') {
    const clean = String(args.path || '').replace(/^\/+/, '').trim();
    if (!proj || !(clean in proj.files)) return { ok: false, error: `File not found: ${clean}` };
    return { ok: true, path: clean, content: proj.files[clean] };
  }

  if (state.settings.restrictedMode && ['write_file', 'patch_file', 'delete_file', 'pc_write_file'].includes(name)) {
    return {
      ok: false,
      error: 'Blocked by Restricted Mode (Read-Only Security Policy). Disable Restricted Mode in Plugins & Skills to allow file edits.'
    };
  }

  if (name === 'write_file') {
    const clean = String(args.path || '').replace(/^\/+/, '').trim();
    if (!clean) return { ok: false, error: 'Invalid empty file path.' };
    const content = typeof args.content === 'string' ? args.content : String(args.content ?? '');
    upsertFile(clean, content, { select: true, source: 'agent' });
    return { ok: true, path: clean, lines: content.split('\n').length };
  }

  if (name === 'patch_file') {
    const clean = String(args.path || '').replace(/^\/+/, '').trim();
    if (!proj || !(clean in proj.files)) return { ok: false, error: `File not found: ${clean}` };
    const existing = proj.files[clean];
    const target = String(args.target ?? '');
    const replacement = String(args.replacement ?? '');
    if (!target || !existing.includes(target)) {
      return { ok: false, error: `Target snippet not found in ${clean}.` };
    }
    upsertFile(clean, existing.replace(target, replacement), { select: true, source: 'agent' });
    return { ok: true, path: clean, replaced: true };
  }

  if (name === 'delete_file') {
    const clean = String(args.path || '').replace(/^\/+/, '').trim();
    if (!proj || !(clean in proj.files)) return { ok: false, error: `File not found: ${clean}` };
    deleteFile(clean);
    return { ok: true, deleted: clean };
  }

  if (name === 'search_files') {
    const query = String(args.query || '').toLowerCase();
    const matches = [];
    for (const [path, content] of Object.entries(proj?.files || {})) {
      String(content || '')
        .split('\n')
        .forEach((line, idx) => {
          if (line.toLowerCase().includes(query)) {
            matches.push({ path, line: idx + 1, text: line.trim().slice(0, 140) });
          }
        });
    }
    return { ok: true, query: args.query, matches: matches.slice(0, 40) };
  }

  if (name === 'run_code') {
    const language = String(args.language || 'python').trim().toLowerCase();
    const code = String(args.code || '');
    const stdin = String(args.stdin || '');
    if (!code.trim()) return { ok: false, error: 'Code cannot be empty.' };

    const headers = { 'Content-Type': 'application/json' };
    if (state.settings.apiKey?.trim()) {
      headers['X-Gemini-Api-Key'] = state.settings.apiKey.trim();
    }
    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({ language, code, stdin })
      });
      const data = await res.json();
      pcBridgeState.terminalHistory.push({
        command: `run (${data.language || language}) · ${data.engine || 'Cloud Runner'}`,
        stdout: data.stdout || (data.ok ? '(completed with no output)' : ''),
        stderr: data.stderr || (!data.ok ? data.error || 'Execution failed' : '')
      });
      if (pcBridgeState.terminalHistory.length > 80) {
        pcBridgeState.terminalHistory.shift();
      }
      emit('pc:terminal');
      return {
        ok: Boolean(data.ok),
        language: data.language || language,
        exitCode: data.exitCode ?? (data.ok ? 0 : 1),
        stdout: data.stdout || '',
        stderr: data.stderr || '',
        engine: data.engine || 'Cloud Runner',
        error: data.error
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'Cloud code execution request failed.' };
    }
  }

  if (name === 'run_terminal') {
    const command = String(args.command || '').trim();
    if (!command) return { ok: false, error: 'Command cannot be empty.' };
    if (args.open_terminal !== false) {
      emit('workspace:open-tab', 'terminal');
    }
    if (pcBridgeState.connected) {
      return pcExec(command);
    }
    const headers = { 'Content-Type': 'application/json' };
    if (state.settings.apiKey?.trim()) headers['X-Gemini-Api-Key'] = state.settings.apiKey.trim();
    try {
      const res = await fetch('/api/terminal', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          command,
          files: proj?.files || {},
          projectName: proj?.name || 'workspace'
        })
      });
      const data = await res.json();
      pcBridgeState.terminalHistory.push({
        time: Date.now(),
        command,
        cwd: `/flux/${proj?.name || 'workspace'}`,
        stdout: data.stdout || '',
        stderr: data.stderr || (data.ok ? '' : data.error || ''),
        exitCode: data.exitCode ?? (data.ok ? 0 : 1)
      });
      if (pcBridgeState.terminalHistory.length > 80) pcBridgeState.terminalHistory.shift();
      emit('pc:terminal');
      return {
        ok: Boolean(data.ok),
        exitCode: data.exitCode ?? (data.ok ? 0 : 1),
        stdout: data.stdout || '',
        stderr: data.stderr || '',
        engine: data.engine || 'FLUX Cloud Terminal'
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'Terminal command failed.' };
    }
  }

  if (name === 'build_exe') {
    const filename = String(args.filename || proj?.activeFile || '').trim();
    if (!filename) return { ok: false, error: 'Specify a source filename to build.' };
    const content = proj?.files?.[filename] || '';
    const outputName = String(args.output_name || `${filename.replace(/\.[^.]+$/, '')}.exe`).trim();
    emit('workspace:open-tab', 'terminal');

    if (pcBridgeState.connected) {
      return pcBuildExe({ filename, content, outputName });
    }

    const headers = { 'Content-Type': 'application/json' };
    if (state.settings.apiKey?.trim()) headers['X-Gemini-Api-Key'] = state.settings.apiKey.trim();
    try {
      const res = await fetch('/api/terminal', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          command: `build-exe ${filename} -o ${outputName}`,
          files: proj?.files || {},
          projectName: proj?.name || 'workspace'
        })
      });
      const data = await res.json();
      pcBridgeState.terminalHistory.push({
        time: Date.now(),
        command: `build-exe ${filename} -o ${outputName}`,
        cwd: `/flux/${proj?.name || 'workspace'}`,
        stdout: data.stdout || '',
        stderr: data.stderr || '',
        exitCode: data.exitCode ?? (data.ok ? 0 : 1)
      });
      emit('pc:terminal');
      return {
        ok: Boolean(data.ok),
        filename,
        outputName,
        stdout: data.stdout || '',
        stderr: data.stderr || '',
        note: 'Verified in Cloud Terminal. Click the "Build .exe" button in the Code editor to download the Windows package, or open FluxAI.exe Desktop App to compile a native Windows .exe directly on disk.'
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'Build request failed.' };
    }
  }

  if (name === 'browser_open') {
    const url = String(args.url || '').trim();
    if (!url) return { ok: false, error: 'URL is required.' };
    emit('browser:open', {
      url,
      title: String(args.title || ''),
      newTab: Boolean(args.new_tab),
      focusDrawer: true
    });
    return { ok: true, opened: url, tab: 'Browser' };
  }

  if (name === 'browser_inspect') {
    const url = String(args.url || '').trim();
    if (!url) return { ok: false, error: 'URL is required.' };
    try {
      const res = await fetch(`/api/browser?mode=inspect&url=${encodeURIComponent(url)}`);
      const data = await res.json();
      return data;
    } catch (err) {
      return { ok: false, error: err?.message || 'Failed to inspect web page.' };
    }
  }

  if (name === 'browser_automate') {
    if (typeof window.__fluxBrowserAutomate !== 'function') {
      return { ok: false, error: 'Built-in Browser controller not initialized.' };
    }
    return window.__fluxBrowserAutomate({
      action: String(args.action || 'inspect_dom'),
      url: args.url ? String(args.url) : '',
      selector: args.selector ? String(args.selector) : '',
      text: args.text ? String(args.text) : '',
      value: args.value ? String(args.value) : '',
      viewport: args.viewport ? String(args.viewport) : ''
    });
  }

  if (name === 'spawn_subagents') {
    const tasks = Array.isArray(args.tasks) ? args.tasks : [];
    if (tasks.length === 0) return { ok: false, error: 'Provide at least one sub-agent task.' };
    const results = await spawnParallelAgents(tasks);
    return {
      ok: true,
      count: results.length,
      results: results.map((r) => ({
        role: r.role,
        status: r.status,
        output: (r.output || r.error || '').slice(0, 1500)
      }))
    };
  }

  if (name === 'create_artifact') {
    const art = addArtifact({
      title: String(args.title || 'Artifact'),
      kind: String(args.kind || 'report'),
      content: String(args.content || '')
    });
    return { ok: true, id: art.id, title: art.title, kind: art.kind };
  }

  if (name === 'run_tests') {
    const res = await runAutomatedTestSuite();
    return { ok: res.ok, passed: res.passed, total: res.total, checks: res.checks };
  }

  if (name === 'git_worktree') {
    const act = String(args.action || 'switch');
    const branch = String(args.branch || '').trim();
    return act === 'create' ? createWorktreeBranch(branch) : switchWorktreeBranch(branch);
  }

  // Creative Media Studio Tools (Images, Logos, Video, Voiceover, Music)
  if (
    ['generate_image', 'generate_logo', 'generate_video', 'generate_audio', 'generate_music'].includes(name)
  ) {
    const pushMediaItem = (item) => {
      if (!assistantMsg) return;
      if (!Array.isArray(assistantMsg.generatedMedia)) assistantMsg.generatedMedia = [];
      assistantMsg.generatedMedia.push(item);
      emit('chat:change');
    };

    const slug = String(args.title || args.brand_name || name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'flux-media';

    // If generate_logo includes crisp editable SVG vector code, save & display it right away!
    let savedSvgPath = '';
    if (name === 'generate_logo' && typeof args.svg_code === 'string' && args.svg_code.includes('<svg')) {
      const svgClean = args.svg_code.trim();
      savedSvgPath = `${slug}-logo.svg`;
      upsertFile(savedSvgPath, svgClean, { select: true, source: 'agent' });
      const b64Svg = btoa(unescape(encodeURIComponent(svgClean)));
      pushMediaItem({
        kind: 'image',
        mimeType: 'image/svg+xml',
        dataUrl: `data:image/svg+xml;base64,${b64Svg}`,
        title: `${args.brand_name || 'Brand'} Logo (Vector SVG)`,
        filename: savedSvgPath,
        modelUsed: 'Vector SVG Studio'
      });
    }

    let apiRes = await callMediaApi({
      action: name,
      prompt: String(args.prompt || ''),
      aspectRatio: args.aspect_ratio || (name === 'generate_logo' ? '1:1' : '16:9'),
      imageSize: '1K'
    });

    if (apiRes?.ok && apiRes.pending && apiRes.interactionId) {
      apiRes = await pollMediaUntilDone(apiRes.interactionId);
    }

    if (apiRes?.ok && Array.isArray(apiRes.media) && apiRes.media.length > 0) {
      for (let i = 0; i < apiRes.media.length; i++) {
        let m = apiRes.media[i];
        if (!m.data && m.uri) {
          const fetched = await callMediaApi({ action: 'fetch_uri', uri: m.uri });
          if (fetched?.ok && fetched.data) {
            m = { ...m, data: fetched.data, mimeType: fetched.mimeType || m.mimeType };
          }
        }
        if (!m.data) continue;
        const ext = m.mimeType.includes('mp4')
          ? 'mp4'
          : m.mimeType.includes('wav')
            ? 'wav'
            : m.mimeType.includes('mpeg') || m.mimeType.includes('mp3')
              ? 'mp3'
              : m.mimeType.includes('jpeg') || m.mimeType.includes('jpg')
                ? 'jpg'
                : 'png';
        pushMediaItem({
          kind: m.kind || (name === 'generate_video' ? 'video' : name === 'generate_audio' || name === 'generate_music' ? 'audio' : 'image'),
          mimeType: m.mimeType,
          dataUrl: `data:${m.mimeType};base64,${m.data}`,
          title: args.title || args.brand_name || (name === 'generate_video' ? 'Generated Video' : name === 'generate_music' ? 'Generated Music' : name === 'generate_audio' ? 'Generated Voiceover' : 'Generated Image'),
          filename: `${slug}${i > 0 ? `-${i + 1}` : ''}.${ext}`,
          modelUsed: apiRes.modelUsed || 'Gemini Media'
        });
      }
      return {
        ok: true,
        generatedCount: apiRes.media.length,
        savedSvgPath: savedSvgPath || undefined,
        modelUsed: apiRes.modelUsed,
        note: 'Rendered inline in chat with download buttons.'
      };
    }

    // If vector SVG logo already succeeded even when paid raster image API returned quota/tier error
    if (savedSvgPath) {
      return {
        ok: true,
        savedSvgPath,
        note: 'Vector SVG logo created, saved to workspace, and displayed inline with SVG + PNG export.'
      };
    }

    return {
      ok: false,
      error: apiRes?.error || 'Media generation did not return output (check Gemini API tier/quota).'
    };
  }

  // Real Local PC Bridge Tools
  if (name === 'pc_install_package') {
    return pcInstall({
      manager: String(args.manager || ''),
      pkg: String(args.package || ''),
      cwd: String(args.cwd || ''),
      global: Boolean(args.global)
    });
  }
  if (name === 'pc_run_command') {
    return pcExec(String(args.command || ''), String(args.cwd || ''), {
      shell: args.shell ? String(args.shell) : '',
      timeoutMs: args.timeoutMs ? Number(args.timeoutMs) : 120000
    });
  }
  if (name === 'pc_start_server') {
    const res = await pcStartServer(
      String(args.command || ''),
      String(args.cwd || ''),
      Number(args.port) || 0
    );
    if (res?.ok && res.url) {
      emit('preview:live-url', res.url);
    }
    return res;
  }
  if (name === 'set_preview_url') {
    const url = String(args.url || '').trim();
    emit('preview:live-url', url);
    return { ok: true, url };
  }
  if (name === 'pc_list_dir') {
    return pcListDir(String(args.dir || ''));
  }
  if (name === 'pc_read_file') {
    return pcReadFile(String(args.path || ''));
  }
  if (name === 'pc_write_file') {
    return pcWriteFile(String(args.path || ''), String(args.content ?? ''));
  }
  if (name === 'pc_open_app') {
    return pcOpenApp(String(args.target || ''));
  }
  if (name === 'pc_screenshot') {
    return pcScreenshot();
  }
  if (name === 'pc_mouse') {
    return pcMouse(args);
  }
  if (name === 'pc_keyboard') {
    return pcKeyboard(args);
  }

  // Vercel Integration Tools
  if (name === 'deploy_to_vercel') {
    const { token, teamId } = state.integrations.vercel || {};
    const res = await callIntegrationsApi('vercel', 'deploy', token, {
      projectName: args.project_name || proj?.name || 'flux-app',
      teamId,
      files: proj?.files || {}
    });
    if (res.ok && res.url) {
      addProjectLink({ title: `${res.projectName || proj?.name} — Live App`, url: res.url, kind: 'vercel' });
    }
    return res;
  }

  if (name === 'vercel_list_projects') {
    const { token, teamId } = state.integrations.vercel || {};
    return callIntegrationsApi('vercel', 'list_projects', token, { teamId });
  }

  // GitHub Integration Tools
  if (name === 'github_create_repo') {
    const { token } = state.integrations.github || {};
    const res = await callIntegrationsApi('github', 'create_repo', token, args);
    if (res.ok && res.url) {
      addProjectLink({ title: res.full_name || args.name, url: res.url, kind: 'github' });
    }
    return res;
  }

  if (name === 'github_push_files') {
    const { token } = state.integrations.github || {};
    const res = await callIntegrationsApi('github', 'push_files', token, {
      repo: args.repo || proj?.name || 'flux-project',
      branch: args.branch || 'main',
      message: args.commit_message || 'feat: push workspace files from FLUX AI',
      files: proj?.files || {}
    });
    if (res.ok && res.url) {
      addProjectLink({ title: res.repo || args.repo, url: res.url, kind: 'github' });
    }
    return res;
  }

  if (name === 'github_list_repos') {
    const { token } = state.integrations.github || {};
    return callIntegrationsApi('github', 'list_repos', token, {});
  }

  // Custom External App Connector Tool
  if (name === 'call_connected_app') {
    const targetName = String(args.connector_name || '').toLowerCase();
    const conn = (state.integrations.customConnectors || []).find(
      (c) => c.name.toLowerCase() === targetName
    );
    if (!conn) {
      return { ok: false, error: `Connected app "${args.connector_name}" not found in Plugins.` };
    }
    const suffix = args.path ? `/${String(args.path).replace(/^\/+/, '')}` : '';
    const fullUrl = `${conn.baseUrl}${suffix}`;
    return callIntegrationsApi('custom_http', 'request', '', {
      url: fullUrl,
      method: args.method || 'GET',
      body: args.body,
      authHeaderName: conn.authHeaderName,
      authHeaderValue: conn.authHeaderValue
    });
  }

  return { ok: false, error: `Unknown tool: ${name}` };
}

let approvalResolver = null;

export function resolveToolApproval(decision) {
  const pending = state.pendingApproval;
  state.pendingApproval = null;
  emit('approval:change', null);

  if (pending) {
    if (decision === 'session') {
      state.sessionAllowedTools.add(pending.toolKey);
    } else if (decision === 'always') {
      allowToolForever(pending.toolKey);
    }
  }

  if (approvalResolver) {
    const fn = approvalResolver;
    approvalResolver = null;
    fn(decision);
  }
}

function requestApprovalIfNeeded(toolName, args, execMode) {
  if (execMode !== 'Request Review') return Promise.resolve('once');
  if (!APPROVAL_REQUIRED_TOOLS.has(toolName)) return Promise.resolve('once');

  const toolKey = TOOL_NAMESPACES[toolName] || toolName;
  if (
    state.sessionAllowedTools.has(toolKey) ||
    state.integrations.alwaysAllowedTools.includes(toolKey)
  ) {
    return Promise.resolve('once');
  }

  return new Promise((resolve) => {
    approvalResolver = resolve;
    state.pendingApproval = { toolName, toolKey, args };
    emit('approval:change', state.pendingApproval);
  });
}

async function streamInteraction({ payload, signal, onEvent }) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.settings.apiKey?.trim()) {
    headers['X-Gemini-Api-Key'] = state.settings.apiKey.trim();
  }

  let response;
  let lastFetchErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reqPayload = attempt === 0
        ? payload
        : { ...payload, previous_interaction_id: undefined };
      response = await fetch('/api/gemini', {
        method: 'POST',
        headers,
        body: JSON.stringify(reqPayload),
        signal
      });
      lastFetchErr = null;
      break;
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      lastFetchErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  }
  if (lastFetchErr || !response) {
    throw new Error(
      `Connection interrupted (${lastFetchErr?.message || 'Network error'}). Please check your internet and retry.`
    );
  }

  if (!response.ok) {
    let msg = `Gemini API error (${response.status})`;
    try {
      const errJson = await response.json();
      msg = errJson?.error?.message || errJson?.error || errJson?.message || msg;
    } catch {
      const txt = await response.text();
      if (txt) msg = txt;
    }
    throw new Error(msg);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      const dataLines = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length === 0) continue;
      const rawData = dataLines.join('\n').trim();
      if (!rawData || rawData === '[DONE]') continue;
      try {
        onEvent(JSON.parse(rawData));
      } catch {
        // Ignore partial chunk
      }
    }
  }
}

let activeAbortController = null;

export function stopAgentRun() {
  if (approvalResolver) {
    resolveToolApproval('deny');
  }
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
}

function makeConversationTitle(prompt) {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  return cleaned.length > 32 ? `${cleaned.slice(0, 32)}...` : cleaned || 'Conversation';
}

const QUICK_ACTION_RE = /\b(build|make|create|write|edit|fix|code|app|site|web|file|folder|install|run|cmd|terminal|pc|game|play|screen|click|image|logo|video|voice|audio|music|deploy|vercel|github|push|open|download|python|react|node|html|css|js|pos|hadanna|karanna|hoda|danna)\b/i;

function isQuickChatPrompt(text) {
  const clean = String(text || '').trim();
  if (!clean || clean.length > 75) return false;
  if (clean.includes('\n')) return false;
  return !QUICK_ACTION_RE.test(clean);
}

let sessionFallbackModel = null;
let sessionFallbackExpiry = 0;

function getEffectiveModel() {
  const chosen = state.settings.model || 'gemini-helium';
  if (sessionFallbackModel && Date.now() < sessionFallbackExpiry && chosen === 'gemini-helium') {
    return sessionFallbackModel;
  }
  return chosen;
}

export async function runAgentPrompt(userPrompt, { onWorkspaceUpdated, onAutoOpenPreview } = {}) {
  const attachedImages = [...(state.attachedImages || [])];
  const prompt = String(userPrompt || '').trim() || (attachedImages.length > 0 ? 'Analyze this image and help me with it.' : '');
  if (!prompt || state.isGenerating) return;

  if (!hasConfiguredGeminiKey()) {
    emit('agent:missing-key');
    return;
  }

  const proj = ensureActiveProject(makeConversationTitle(prompt));
  const conv = getActiveConversation();

  if (conv.messages.length === 0) {
    conv.title = makeConversationTitle(prompt);
  }
  conv.updatedAt = Date.now();
  proj.updatedAt = Date.now();

  state.isGenerating = true;
  emit('agent:status', { isGenerating: true });

  const mentionedFiles = [...state.attachedFiles];
  state.attachedFiles = [];
  state.attachedImages = [];
  emit('attachments:change');

  const userMsg = {
    id: `msg_${Date.now()}_u`,
    role: 'user',
    text: prompt,
    attachments: mentionedFiles,
    images: attachedImages.map((img) => ({
      name: img.name,
      mimeType: img.mimeType,
      dataUrl: img.dataUrl
    })),
    createdAt: Date.now()
  };

  const requestStartedAt = Date.now();
  const assistantMsg = {
    id: `msg_${Date.now()}_a`,
    role: 'assistant',
    model: state.settings.model,
    thought: '',
    text: '',
    planSteps: [],
    toolCalls: [],
    modifiedFiles: [],
    createdLinks: [],
    usage: null,
    error: null,
    streaming: true,
    startedAt: requestStartedAt,
    elapsedSec: 0,
    createdAt: requestStartedAt
  };

  conv.messages.push(userMsg, assistantMsg);
  saveProjects();
  emit('projects:list', state.projects);
  emit('chat:change', conv.messages);

  // Live 1s thinking timer tick
  const timerHandle = setInterval(() => {
    assistantMsg.elapsedSec = Math.max(1, Math.floor((Date.now() - requestStartedAt) / 1000));
    emit('chat:timer', { id: assistantMsg.id, elapsedSec: assistantMsg.elapsedSec });
  }, 1000);

  activeAbortController = new AbortController();
  const signal = activeAbortController.signal;

  const envMode = state.settings.envMode || 'Remote';
  const execMode = state.settings.execMode || 'Turbo';
  const quickChat =
    attachedImages.length === 0 &&
    (envMode === 'Chat' || (mentionedFiles.length === 0 && isQuickChatPrompt(prompt)));
  const defaultInstruction =
    quickChat
      ? SYSTEM_INSTRUCTION_CHAT
      : execMode === 'Plan'
        ? SYSTEM_INSTRUCTION_PLAN
        : SYSTEM_INSTRUCTION_AGENT;
  const activeSkillsBlock = (state.skills || [])
    .filter((s) => s.enabled)
    .map((s) => `- ${s.name}: ${s.instructions}`)
    .join('\n');
  const rulesBlock = state.customRules?.trim() ? `\n\nUSER CUSTOM RULES (MUST FOLLOW):\n${state.customRules.trim()}` : '';
  const skillsBlock = activeSkillsBlock ? `\n\nACTIVE AGENT SKILLS:\n${activeSkillsBlock}` : '';
  const restrictedNote = state.settings.restrictedMode
    ? '\n\nSECURITY: Workspace is in RESTRICTED READ-ONLY MODE. Do NOT modify or delete files.'
    : '';
  const systemInstruction =
    (state.settings.customSystemPrompt?.trim() || defaultInstruction) +
    (quickChat ? '' : `${skillsBlock}${rulesBlock}${restrictedNote}`);
  const maxSteps = quickChat ? 1 : Math.max(1, Math.min(15, Number(state.settings.maxAgentSteps) || MAX_AGENT_STEPS));

  const connectedList = [];
  if (pcBridgeState.connected) {
    const toolsStr =
      Array.isArray(pcBridgeState.info?.tools) && pcBridgeState.info.tools.length > 0
        ? ` · installed tools: ${pcBridgeState.info.tools.join(', ')}`
        : '';
    connectedList.push(`Local PC Bridge (${pcBridgeState.info?.platform || 'OS'} · ${pcBridgeState.info?.hostname || 'PC'} · cwd: ${pcBridgeState.info?.cwd || ''}${toolsStr})`);
  }
  if (state.integrations.vercel?.connected) connectedList.push(`Vercel (${state.integrations.vercel.username})`);
  if (state.integrations.github?.connected) connectedList.push(`GitHub (@${state.integrations.github.username})`);
  for (const c of state.integrations.customConnectors || []) {
    connectedList.push(`CustomApp:${c.name}`);
  }

  let contextualInput = prompt;
  if (!quickChat) {
    const fileKeys = Object.keys(proj.files);
    const fileListSummary = fileKeys.length > 0 ? fileKeys.join(', ') : '(empty workspace — no files yet)';
    const folderNote = proj.localFolderName ? ` | Local PC Folder: "${proj.localFolderName}"` : '';
    const pluginNote = connectedList.length > 0 ? ` | Active Integrations: ${connectedList.join(', ')}` : '';
    let attachedSnippet = '';
    for (const f of mentionedFiles) {
      if (f in proj.files) {
        attachedSnippet += `\n\n--- Mentioned file: ${f} ---\n${proj.files[f].slice(0, 6000)}`;
      }
    }
    contextualInput = `[Project: "${proj.name}"${folderNote}${pluginNote} | Files: ${fileListSummary}]${attachedSnippet}\n\n${prompt}`;
  }

  let currentInput =
    attachedImages.length > 0
      ? [
          { type: 'text', text: contextualInput },
          ...attachedImages.map((img) => ({
            type: 'image',
            mime_type: img.mimeType || 'image/png',
            data: img.data
          }))
        ]
      : contextualInput;
  let currentInteractionId = conv.previousInteractionId || undefined;
  let totalTokensAccum = null;
  let anyFileModified = false;

  const extractStepText = (contentArr) => {
    if (!Array.isArray(contentArr)) return '';
    return contentArr
      .filter((c) => c && (c.type === 'text' || typeof c.text === 'string'))
      .map((c) => c.text || '')
      .join('');
  };

  try {
    const tools = quickChat
      ? (state.settings.searchGrounding ? [{ type: 'google_search' }] : [])
      : buildToolDeclarations({
          envMode,
          execMode,
          includeGoogleSearch: Boolean(state.settings.searchGrounding)
        });

    const activeRequestModel = getEffectiveModel();
    assistantMsg.model = activeRequestModel;

    for (let stepTurn = 0; stepTurn < maxSteps; stepTurn++) {
      const pendingCallsByIndex = new Map();
      let completedInteractionId = null;
      let completedStatus = 'completed';
      let turnTextReceived = false;

      const generationConfig = {};
      if (quickChat) {
        generationConfig.thinking_level = 'low';
      } else {
        generationConfig.max_output_tokens = 16384;
        if (state.settings.thinkingSummaries) {
          generationConfig.thinking_summaries = 'auto';
        }
        if (state.settings.thinkingEffort) {
          generationConfig.thinking_level = state.settings.thinkingEffort;
        }
      }

      const payload = {
        model: activeRequestModel,
        apiVersion: state.settings.apiVersion || 'v1',
        input: currentInput,
        system_instruction: systemInstruction,
        tools: tools.length > 0 ? tools : undefined,
        generation_config: Object.keys(generationConfig).length > 0 ? generationConfig : undefined,
        previous_interaction_id: currentInteractionId,
        stream: true
      };

      await streamInteraction({
        payload,
        signal,
        onEvent: (event) => {
          const type = event.event_type;

          if (type === 'flux.model_fallback' && event.to) {
            assistantMsg.model = `${event.to} (auto-fallback)`;
            sessionFallbackModel = event.to;
            sessionFallbackExpiry = Date.now() + 10 * 60 * 1000;
            emit('chat:change', conv.messages);
          } else if ((type === 'interaction.created' || type === 'interaction.start') && (event.interaction?.id || event.id)) {
            completedInteractionId = event.interaction?.id || event.id;
          } else if (type === 'step.start') {
            const step = event.step || {};
            if (step.type === 'model_output') {
              const initialText = extractStepText(step.content);
              if (initialText) {
                turnTextReceived = true;
                assistantMsg.text += initialText;
                emit('chat:change', conv.messages);
              }
            } else if (step.type === 'thought') {
              const initialThought =
                (typeof step.summary === 'string' ? step.summary : '') ||
                extractStepText(step.summary) ||
                extractStepText(step.content);
              if (initialThought) {
                assistantMsg.thought += initialThought;
                emit('chat:change', conv.messages);
              }
            } else if (step.type === 'function_call') {
              const callObj = {
                id: step.id || `call_${Date.now()}_${event.index}`,
                name: step.name || 'tool',
                namespace: TOOL_NAMESPACES[step.name] || step.name || 'tool',
                argsStr: '',
                initialArgs: step.arguments && Object.keys(step.arguments).length > 0 ? step.arguments : null,
                args: null,
                target: '',
                status: 'running',
                summary: 'Running...'
              };
              pendingCallsByIndex.set(event.index, callObj);
              if (step.name !== 'update_plan') {
                assistantMsg.toolCalls.push(callObj);
              }
              emit('chat:change', conv.messages);
            } else if (step.type === 'google_search_call') {
              const searchObj = {
                id: step.id || `search_${event.index}`,
                name: 'google_search',
                namespace: 'google/search',
                target: 'Searching web...',
                status: 'running',
                summary: ''
              };
              pendingCallsByIndex.set(event.index, searchObj);
              assistantMsg.toolCalls.push(searchObj);
              emit('chat:change', conv.messages);
            }
          } else if (type === 'step.delta' || type === 'content.delta') {
            const delta = event.delta || {};
            if (delta.type === 'thought_summary') {
              const t = delta.content?.text || delta.text || '';
              if (t) {
                assistantMsg.thought += t;
                emit('chat:change', conv.messages);
              }
            } else if (delta.type === 'text') {
              const chunk = delta.text || delta.content?.text || '';
              if (chunk) {
                turnTextReceived = true;
                assistantMsg.text += chunk;
                emit('chat:change', conv.messages);
              }
            } else if (delta.type === 'arguments_delta') {
              const callObj = pendingCallsByIndex.get(event.index);
              if (callObj && typeof delta.arguments === 'string') {
                callObj.argsStr += delta.arguments;
              }
            } else if (delta.type === 'function_call') {
              const callObj = pendingCallsByIndex.get(event.index);
              if (callObj && delta.arguments && typeof delta.arguments === 'object') {
                callObj.initialArgs = delta.arguments;
              }
            } else if (delta.type === 'google_search_call') {
              const searchObj = pendingCallsByIndex.get(event.index);
              const q = delta.arguments?.queries?.[0];
              if (searchObj && q) {
                searchObj.target = q;
                searchObj.status = 'done';
                searchObj.summary = 'Grounded';
                emit('chat:change', conv.messages);
              }
            }
          } else if (type === 'interaction.completed' || type === 'interaction.complete') {
            const inter = event.interaction || event;
            if (inter?.id) completedInteractionId = inter.id;
            if (inter?.status) completedStatus = inter.status;
            if (inter?.usage) totalTokensAccum = inter.usage;

            if (!turnTextReceived) {
              let fallbackText = '';
              if (typeof inter?.output_text === 'string' && inter.output_text) {
                fallbackText = inter.output_text;
              } else if (Array.isArray(inter?.steps)) {
                fallbackText = inter.steps
                  .filter((s) => s?.type === 'model_output')
                  .map((s) => extractStepText(s.content))
                  .join('');
              } else if (Array.isArray(inter?.outputs)) {
                fallbackText = extractStepText(inter.outputs);
              }
              if (fallbackText) {
                turnTextReceived = true;
                assistantMsg.text += fallbackText;
                emit('chat:change', conv.messages);
              }
            }
          } else if (type === 'error' || event.error) {
            throw new Error(event.error?.message || event.message || 'Stream error from Gemini');
          }
        }
      });

      if (completedInteractionId) {
        currentInteractionId = completedInteractionId;
        conv.previousInteractionId = completedInteractionId;
      }

      const functionCalls = Array.from(pendingCallsByIndex.values()).filter(
        (c) => c.name !== 'google_search'
      );

      if (functionCalls.length === 0 || completedStatus === 'completed') {
        break;
      }

      const functionResults = [];
      let mutatedTurn = false;

      for (const call of functionCalls) {
        let parsedArgs = call.initialArgs || {};
        if (call.argsStr) {
          try {
            parsedArgs = JSON.parse(call.argsStr);
          } catch {
            parsedArgs = call.initialArgs || {};
          }
        }

        call.args = Object.fromEntries(
          Object.entries(parsedArgs || {}).map(([k, v]) => [
            k,
            typeof v === 'string' && v.length > 240 ? `${v.slice(0, 240)}... (${v.length} chars)` : v
          ])
        );
        call.target =
          parsedArgs.path ||
          parsedArgs.command ||
          parsedArgs.target ||
          parsedArgs.project_name ||
          parsedArgs.repo ||
          parsedArgs.name ||
          parsedArgs.connector_name ||
          parsedArgs.query ||
          '';

        call.summary = 'Waiting for approval...';
        emit('chat:change', conv.messages);
        const decision = await requestApprovalIfNeeded(call.name, call.args, execMode);

        let result;
        if (decision === 'deny') {
          call.status = 'error';
          call.summary = 'Skipped by user';
          result = { ok: false, skipped: true, error: 'User declined to execute this tool.' };
        } else {
          call.summary = 'Running...';
          emit('chat:change', conv.messages);
          result = await executeTool(call.name, parsedArgs, assistantMsg);
          call.status = result.ok ? 'done' : 'error';
          call.summary = result.ok
            ? call.name === 'write_file'
              ? `${result.lines} lines`
              : call.name === 'pc_run_command'
                ? `exit ${result.exitCode ?? 0}`
                : call.name === 'pc_screenshot'
                  ? `${result.width || ''}x${result.height || ''} PNG`
                  : call.name === 'list_files'
                    ? `${result.files.length} files`
                    : call.name === 'deploy_to_vercel'
                      ? 'Deployed live'
                      : call.name === 'github_push_files'
                        ? `${result.pushedFiles} files pushed`
                        : 'Done'
            : 'Failed';

          if (['write_file', 'patch_file', 'delete_file'].includes(call.name) && result.ok) {
            mutatedTurn = true;
            anyFileModified = true;
            if (call.target && !assistantMsg.modifiedFiles.includes(call.target)) {
              assistantMsg.modifiedFiles.push(call.target);
            }
          }

          if (result.ok && result.url) {
            assistantMsg.createdLinks.push({
              title: result.projectName || result.repo || result.full_name || result.url,
              url: result.url,
              kind: call.name.startsWith('github') ? 'github' : 'vercel'
            });
          }
        }

        // Multimodal screenshot result feeds live PNG directly back to Gemini Vision!
        let resultContent;
        const shotB64 = result.imageBase64 || result.data;
        if (call.name === 'pc_screenshot' && result.ok && shotB64) {
          resultContent = [
            {
              type: 'text',
              text: JSON.stringify({ ok: true, width: result.width, height: result.height })
            },
            {
              type: 'image',
              data: shotB64,
              mime_type: result.mimeType || 'image/png'
            }
          ];
        } else {
          resultContent = [{ type: 'text', text: JSON.stringify(result) }];
        }

        functionResults.push({
          type: 'function_result',
          name: call.name,
          call_id: call.id,
          result: { content: resultContent }
        });
      }

      if (mutatedTurn && onWorkspaceUpdated) {
        onWorkspaceUpdated();
      }
      emit('chat:change', conv.messages);

      currentInput = functionResults;
    }

    assistantMsg.usage = totalTokensAccum;
    if (anyFileModified && execMode === 'Turbo' && onAutoOpenPreview) {
      onAutoOpenPreview();
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      assistantMsg.text += (assistantMsg.text ? '\n\n' : '') + '_Stopped by user._';
    } else {
      assistantMsg.error = err.message || 'Failed to communicate with Gemini API.';
    }
  } finally {
    clearInterval(timerHandle);
    assistantMsg.elapsedSec = Math.max(1, Math.floor((Date.now() - requestStartedAt) / 1000));
    addRequestLog({
      model: state.settings.model,
      mode: `${envMode}/${execMode}`,
      prompt: prompt.slice(0, 120),
      tokens: assistantMsg.usage?.total_tokens || 0,
      latencyMs: Date.now() - requestStartedAt,
      toolsCount: assistantMsg.toolCalls.length,
      ok: !assistantMsg.error,
      error: assistantMsg.error
    });
    assistantMsg.streaming = false;
    conv.updatedAt = Date.now();
    state.isGenerating = false;
    activeAbortController = null;
    saveProjects();
    emit('chat:change', conv.messages);
    emit('projects:list', state.projects);
    emit('agent:status', { isGenerating: false });
  }
}

export async function runInteractiveDemo({ onWorkspaceUpdated, onAutoOpenPreview } = {}) {
  if (state.isGenerating) return;
  const proj = ensureActiveProject('Focus Timer');
  const conv = getActiveConversation();

  if (conv.messages.length === 0) {
    conv.title = 'Build Focus Timer App';
  }
  state.isGenerating = true;
  emit('agent:status', { isGenerating: true });

  const startedAt = Date.now();
  const userMsg = {
    id: `msg_${Date.now()}_du`,
    role: 'user',
    text: 'Build a sleek interactive Pomodoro Focus Timer with session tracking and Spacebar shortcut.',
    createdAt: startedAt
  };

  const assistantMsg = {
    id: `msg_${Date.now()}_da`,
    role: 'assistant',
    model: 'Flux Demo',
    thought: '',
    text: '',
    planSteps: [
      { title: 'Design Focus Timer layout and modes', status: 'in_progress' },
      { title: 'Build SVG progress ring & CSS styling', status: 'pending' },
      { title: 'Wire countdown logic & Spacebar shortcut', status: 'pending' },
      { title: 'Verify live preview rendering', status: 'pending' }
    ],
    toolCalls: [],
    modifiedFiles: [],
    createdLinks: [],
    usage: null,
    error: null,
    streaming: true,
    startedAt,
    elapsedSec: 1,
    createdAt: startedAt
  };

  conv.messages.push(userMsg, assistantMsg);
  emit('projects:list', state.projects);
  emit('chat:change', conv.messages);

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  assistantMsg.thought = 'Designing a minimalist Focus Timer with circular SVG ring, 25m / 5m / 15m presets, Spacebar shortcut, and completed session counter...';
  emit('chat:change', conv.messages);
  await wait(350);

  const demoFiles = {
    'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Flux Focus Timer</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="timer-shell">
    <div class="mode-tabs" role="tablist">
      <button class="mode-btn active" data-mins="25">Focus · 25m</button>
      <button class="mode-btn" data-mins="5">Short · 5m</button>
      <button class="mode-btn" data-mins="15">Long · 15m</button>
    </div>
    <div class="ring-wrap">
      <svg class="progress-ring" viewBox="0 0 220 220" width="220" height="220">
        <circle class="ring-bg" cx="110" cy="110" r="96" />
        <circle id="ringProgress" class="ring-fg" cx="110" cy="110" r="96" />
      </svg>
      <div class="time-readout">
        <div id="clockDisplay" class="clock">25:00</div>
        <div id="stateLabel" class="state-label">Ready to focus</div>
      </div>
    </div>
    <div class="controls">
      <button id="btnStartPause" class="btn-primary">Start Session</button>
      <button id="btnReset" class="btn-secondary">Reset</button>
    </div>
    <div class="footer-stats">
      <span>Completed today: <strong id="sessionCount">0</strong></span>
      <span>Shortcut: <kbd>Space</kbd></span>
    </div>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
    'styles.css': `* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #07080a; color: #eceff4; font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif; }
.timer-shell { width: min(380px, 92vw); padding: 28px 24px; border-radius: 18px; background: #111317; border: 1px solid rgba(255,255,255,0.09); display: flex; flex-direction: column; align-items: center; gap: 22px; }
.mode-tabs { display: flex; gap: 6px; padding: 4px; border-radius: 10px; background: #07080a; border: 1px solid rgba(255,255,255,0.07); }
.mode-btn { border: none; background: transparent; color: #9aa0ab; font-size: 12.5px; font-weight: 500; padding: 7px 11px; border-radius: 7px; cursor: pointer; }
.mode-btn.active { background: #1d2129; color: #f8fafc; }
.ring-wrap { position: relative; width: 220px; height: 220px; display: grid; place-items: center; }
.progress-ring { transform: rotate(-90deg); }
.ring-bg { fill: none; stroke: rgba(255,255,255,0.08); stroke-width: 8; }
.ring-fg { fill: none; stroke: #10b981; stroke-width: 8; stroke-linecap: round; transition: stroke-dashoffset 0.35s ease; }
.time-readout { position: absolute; text-align: center; }
.clock { font-size: 46px; font-weight: 700; letter-spacing: -0.04em; font-variant-numeric: tabular-nums; }
.state-label { font-size: 12.5px; color: #9aa0ab; margin-top: 2px; }
.controls { display: flex; gap: 10px; width: 100%; }
.controls button { flex: 1; padding: 11px 14px; border-radius: 9px; font: inherit; font-weight: 600; cursor: pointer; border: 1px solid transparent; }
.btn-primary { background: #10b981; color: #041d15; }
.btn-secondary { background: #1b1f27; color: #e2e8f0; border-color: rgba(255,255,255,0.09); }
.footer-stats { width: 100%; display: flex; justify-content: space-between; font-size: 12px; color: #9aa0ab; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 14px; }
kbd { padding: 2px 6px; border-radius: 4px; background: #07080a; border: 1px solid rgba(255,255,255,0.14); color: #e2e8f0; font-size: 11px; }
`,
    'app.js': `const ring = document.getElementById('ringProgress');
const clockEl = document.getElementById('clockDisplay');
const stateEl = document.getElementById('stateLabel');
const btnStart = document.getElementById('btnStartPause');
const sessionEl = document.getElementById('sessionCount');
const CIRCUMFERENCE = 2 * Math.PI * 96;
ring.style.strokeDasharray = CIRCUMFERENCE;
let totalSeconds = 25 * 60, remaining = totalSeconds, running = false, timerId = null, sessions = 0;

function render() {
  const m = String(Math.floor(remaining / 60)).padStart(2, '0');
  const s = String(remaining % 60).padStart(2, '0');
  clockEl.textContent = \`\${m}:\${s}\`;
  ring.style.strokeDashoffset = String(CIRCUMFERENCE * (remaining / totalSeconds));
  btnStart.textContent = running ? 'Pause' : 'Start Session';
  stateEl.textContent = running ? 'Focus in progress' : 'Ready to focus';
}

function toggle() {
  running = !running;
  if (running) {
    timerId = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(timerId);
        running = false;
        sessions += 1;
        sessionEl.textContent = String(sessions);
        remaining = totalSeconds;
      }
      render();
    }, 1000);
  } else {
    clearInterval(timerId);
  }
  render();
}

btnStart.addEventListener('click', toggle);
document.getElementById('btnReset').addEventListener('click', () => { clearInterval(timerId); running = false; remaining = totalSeconds; render(); });
document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    clearInterval(timerId);
    running = false;
    totalSeconds = Number(btn.dataset.mins) * 60;
    remaining = totalSeconds;
    render();
  });
});
window.addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); toggle(); } });
render();
`
  };

  const entries = Object.entries(demoFiles);
  for (let i = 0; i < entries.length; i++) {
    const [path, content] = entries[i];
    const call = {
      id: `demo_${path}`,
      name: 'write_file',
      namespace: 'workspace/write_file',
      args: { path, content: `${content.slice(0, 140)}...` },
      target: path,
      status: 'running',
      summary: 'Writing...'
    };
    assistantMsg.toolCalls.push(call);
    emit('chat:change', conv.messages);
    await wait(240);
    upsertFile(path, content, { select: path === 'index.html', source: 'agent' });
    call.status = 'done';
    call.summary = `${content.split('\n').length} lines`;
    assistantMsg.modifiedFiles.push(path);
    assistantMsg.planSteps[i].status = 'done';
    if (assistantMsg.planSteps[i + 1]) assistantMsg.planSteps[i + 1].status = 'in_progress';
    assistantMsg.elapsedSec = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
    if (onWorkspaceUpdated) onWorkspaceUpdated();
    emit('chat:change', conv.messages);
  }

  assistantMsg.planSteps[3].status = 'done';
  assistantMsg.text = 'Built the **Flux Focus Timer** across `index.html`, `styles.css`, and `app.js`. Connect your **Local PC Bridge** (bottom-left sidebar) to run Python/Node/Go/Rust, install packages, control your PC, or play games autonomously.';
  assistantMsg.streaming = false;
  assistantMsg.elapsedSec = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
  conv.updatedAt = Date.now();
  proj.updatedAt = Date.now();
  state.isGenerating = false;
  saveProjects();
  emit('chat:change', conv.messages);
  emit('projects:list', state.projects);
  emit('agent:status', { isGenerating: false });
  if (onAutoOpenPreview) onAutoOpenPreview();
}
