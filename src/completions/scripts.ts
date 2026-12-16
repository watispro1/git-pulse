export const COMPLETION_SHELLS = ['bash', 'zsh', 'fish', 'powershell'] as const;

export type CompletionShell = (typeof COMPLETION_SHELLS)[number];

export function isCompletionShell(value: string): value is CompletionShell {
  return (COMPLETION_SHELLS as readonly string[]).includes(value);
}

function buildBash(): string {
  return (
    [
      '# bash completion for git-pulse',
      '_git_pulse_completions() {',
      '  local cur="${COMP_WORDS[COMP_CWORD]}"',
      '  local commands="dashboard standup changelog hotspots review compare stats config doctor init completions"',
      '  local global_opts="--json --max-commits --help --version -v"',
      '  local sub="${COMP_WORDS[1]}"',
      '  case "$sub" in',
      '    config)',
      '      if [[ ${COMP_CWORD} -eq 2 ]]; then',
      '        COMPREPLY=( $(compgen -W "show path set unset setup" -- "$cur") )',
      '        return 0',
      '      fi',
      "      if [[ ${COMP_WORDS[2]} == 'set' && ${COMP_CWORD} -eq 3 ]]; then",
      '        COMPREPLY=( $(compgen -W "provider model api-key ollama-url" -- "$cur") )',
      '        return 0',
      '      fi',
      '      COMPREPLY=( $(compgen -W "--json --help" -- "$cur") )',
      '      return 0',
      '      ;;',
      '    completions)',
      '      COMPREPLY=( $(compgen -W "bash zsh fish powershell" -- "$cur") )',
      '      return 0',
      '      ;;',
      '    standup)',
      '      COMPREPLY=( $(compgen -W "--since --ai --copy --json --max-commits --help" -- "$cur") )',
      '      return 0',
      '      ;;',
      '    changelog)',
      '      COMPREPLY=( $(compgen -W "--since --ai --write --json --max-commits --help" -- "$cur") )',
      '      return 0',
      '      ;;',
      '    hotspots)',
      '      COMPREPLY=( $(compgen -W "--top --json --max-commits --help" -- "$cur") )',
      '      return 0',
      '      ;;',
      '    review)',
      '      COMPREPLY=( $(compgen -W "--base --json --max-commits --help" -- "$cur") )',
      '      return 0',
      '      ;;',
      '    compare)',
      '      COMPREPLY=( $(compgen -W "--json --max-commits --help" -- "$cur") )',
      '      return 0',
      '      ;;',
      '    stats)',
      '      COMPREPLY=( $(compgen -W "--author --since --json --max-commits --help" -- "$cur") )',
      '      return 0',
      '      ;;',
      '    init)',
      '      COMPREPLY=( $(compgen -W "--provider --model --ollama-url --force --json --help" -- "$cur") )',
      '      return 0',
      '      ;;',
      '    doctor)',
      '      COMPREPLY=( $(compgen -W "--json --help" -- "$cur") )',
      '      return 0',
      '      ;;',
      '  esac',
      '  if [[ ${COMP_CWORD} -eq 1 ]]; then',
      '    COMPREPLY=( $(compgen -W "$commands $global_opts" -- "$cur") )',
      '  else',
      '    COMPREPLY=( $(compgen -W "$global_opts" -- "$cur") )',
      '  fi',
      '}',
      'complete -F _git_pulse_completions git-pulse',
    ].join('\n') + '\n'
  );
}

function buildZsh(): string {
  return (
    [
      '#compdef git-pulse',
      '',
      '_git-pulse() {',
      '  local -a commands',
      '  commands=(',
      "    'dashboard:Show the repo dashboard'",
      "    'standup:Turn recent commits into standup bullets'",
      "    'changelog:Draft a grouped changelog from commits'",
      "    'hotspots:Rank files by churn and size'",
      "    'review:Summarize changes since a base branch'",
      "    'compare:Compare commits between two refs'",
      "    'stats:Show repository statistics and author filters'",
      "    'config:Show or change AI settings'",
      "    'doctor:Check the local setup'",
      "    'init:Create a config file'",
      "    'completions:Print a shell completion script'",
      '  )',
      '  _arguments -C \\',
      "    '--json[print machine-readable JSON]' \\",
      "    '--max-commits[stop after N commits]:n:' \\",
      "    '--help[show help]' \\",
      "    '--version[show version]' \\",
      "    '1:command:->command' \\",
      "    '*::arg:->args'",
      '  case "$state" in',
      '    command)',
      "      _describe 'command' commands",
      '      ;;',
      '    args)',
      '      case "$words[1]" in',
      "        standup) _arguments '--since[window: 24h, 7d, or a date]:when:' '--ai[use AI]' '--copy[copy report]' '--json[print JSON]' '--max-commits[N]:n:' ;;",
      "        changelog) _arguments '--since[tag, date, or 7d]:when:' '--ai[use AI]' '--write[write draft file]' '--json[print JSON]' '--max-commits[N]:n:' ;;",
      "        hotspots) _arguments '--top[number of files]:n:' '--json[print JSON]' '--max-commits[N]:n:' ;;",
      "        review) _arguments '--base[base ref]:ref:' '--json[print JSON]' '--max-commits[N]:n:' ;;",
      "        compare) _arguments '--json[print JSON]' '--max-commits[N]:n:' '1:from ref:' '2:to ref:' ;;",
      "        stats) _arguments '--author[author name or email]:query:' '--since[window: 24h, 7d, or a date]:when:' '--json[print JSON]' '--max-commits[N]:n:' ;;",
      "        config) _arguments '1:subcommand:(show path set unset setup)' '2:key:(provider model api-key ollama-url)' ;;",
      "        init) _arguments '--provider[AI provider]:(ollama openai anthropic google)' '--model[model name]:model:' '--ollama-url[Ollama URL]:url:' '--force[overwrite config]' '--json[print JSON]' ;;",
      "        doctor) _arguments '--json[print JSON]' ;;",
      "        completions) _arguments '1:shell:(bash zsh fish powershell)' ;;",
      '      esac',
      '      ;;',
      '  esac',
      '}',
      'if [ "$funcstack[1]" = "_git-pulse" ]; then',
      '  _git-pulse "$@"',
      'else',
      '  compdef _git-pulse git-pulse',
      'fi',
    ].join('\n') + '\n'
  );
}

function buildFish(): string {
  return (
    [
      'complete -c git-pulse -f',
      'complete -c git-pulse -l json -d "Print machine-readable JSON"',
      'complete -c git-pulse -l max-commits -r -d "Stop after N commits"',
      'complete -c git-pulse -s v -l version -d "Print version"',
      'complete -c git-pulse -l help -d "Show help"',
      'complete -c git-pulse -n "__fish_use_subcommand" -a dashboard -d "Show the repo dashboard"',
      'complete -c git-pulse -n "__fish_use_subcommand" -a standup -d "Turn recent commits into standup bullets"',
      'complete -c git-pulse -n "__fish_use_subcommand" -a changelog -d "Draft a grouped changelog from commits"',
      'complete -c git-pulse -n "__fish_use_subcommand" -a hotspots -d "Rank files by churn and size"',
      'complete -c git-pulse -n "__fish_use_subcommand" -a review -d "Summarize changes since a base branch"',
      'complete -c git-pulse -n "__fish_use_subcommand" -a compare -d "Compare commits between two refs"',
      'complete -c git-pulse -n "__fish_use_subcommand" -a stats -d "Show repository statistics and author filters"',
      'complete -c git-pulse -n "__fish_use_subcommand" -a config -d "Show or change AI settings"',
      'complete -c git-pulse -n "__fish_use_subcommand" -a doctor -d "Check the local setup"',
      'complete -c git-pulse -n "__fish_use_subcommand" -a init -d "Create a config file"',
      'complete -c git-pulse -n "__fish_use_subcommand" -a completions -d "Print a shell completion script"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from standup" -l since -r -d "Window: 24h, 7d, or a date"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from standup" -l ai -d "Use the configured AI provider"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from standup" -l copy -d "Copy the report to the clipboard"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from changelog" -l since -r -d "Tag, branch or date to start from"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from changelog" -l ai -d "Group semantically with AI"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from changelog" -l write -d "Save the draft to CHANGELOG.draft.md"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from hotspots" -l top -r -d "Number of files to show"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from review" -l base -r -d "Base ref, such as main"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from stats" -l author -r -d "Filter by author name or email"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from stats" -l since -r -d "Window: 24h, 7d, or a date"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from init" -l provider -r -a "ollama openai anthropic google" -d "AI provider"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from init" -l model -r -d "Model name"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from init" -l ollama-url -r -d "Ollama base URL"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from init" -l force -d "Overwrite an existing config"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from config" -a "show path set unset setup" -d "Config action"',
      'complete -c git-pulse -n "__fish_seen_subcommand_from completions" -a "bash zsh fish powershell" -d "Shell"',
    ].join('\n') + '\n'
  );
}

function buildPowerShell(): string {
  return (
    [
      'Register-ArgumentCompleter -Native -CommandName git-pulse -ScriptBlock {',
      '  param($wordToComplete, $commandAst, $cursorPosition)',
      '  $tokens = $commandAst.CommandElements | ForEach-Object { $_.ToString() }',
      "  $commands = @('dashboard', 'standup', 'changelog', 'hotspots', 'review', 'compare', 'stats', 'config', 'doctor', 'init', 'completions')",
      "  $globalOptions = @('--json', '--max-commits', '--help', '--version', '-v')",
      '  $options = $globalOptions',
      '  if ($tokens.Count -le 2) {',
      '    $choices = $commands + $globalOptions',
      '  } else {',
      '    switch ($tokens[1]) {',
      "      'standup' { $options = @('--since', '--ai', '--copy') + $globalOptions }",
      "      'changelog' { $options = @('--since', '--ai', '--write') + $globalOptions }",
      "      'hotspots' { $options = @('--top') + $globalOptions }",
      "      'review' { $options = @('--base') + $globalOptions }",
      "      'stats' { $options = @('--author', '--since') + $globalOptions }",
      "      'init' { $options = @('--provider', '--model', '--ollama-url', '--force') + $globalOptions }",
      "      'config' { $options = @('show', 'path', 'set', 'unset', 'setup') + $globalOptions }",
      "      'completions' { $options = @('bash', 'zsh', 'fish', 'powershell') }",
      '    }',
      '    $choices = $options',
      '  }',
      '  $choices | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {',
      "    [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)",
      '  }',
      '}',
    ].join('\n') + '\n'
  );
}

export function buildCompletionScript(shell: CompletionShell): string {
  switch (shell) {
    case 'bash':
      return buildBash();
    case 'zsh':
      return buildZsh();
    case 'fish':
      return buildFish();
    case 'powershell':
      return buildPowerShell();
  }
}
