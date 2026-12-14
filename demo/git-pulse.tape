# Record the README demo:
#   npm install && npm run build
#   vhs demo/git-pulse.tape
#
# VHS needs a local git-pulse build. The tape hides a small shell function so
# the recorded commands read like the published `git-pulse` command.

Output demo/git-pulse.gif

Set Shell "bash"
Set FontSize 14
Set Width 1200
Set Height 1080
Set Padding 20
Set Framerate 60
Set TypingSpeed 60ms
Set Theme "Catppuccin Mocha"

Hide
Type "bash demo/setup-demo.sh"
Enter
Type "mkdir -p /tmp/git-pulse-demo-bin"
Enter
Type "ln -sf $PWD/dist/index.js /tmp/git-pulse-demo-bin/git-pulse"
Enter
Type "export PATH=/tmp/git-pulse-demo-bin:$PATH"
Enter
Type "cd demo/demo-repo"
Enter
Type "clear"
Enter
Show

Type "git-pulse"
Enter
Sleep 4s

Type "git-pulse standup --since 7d"
Enter
Sleep 3s

Type "git-pulse hotspots --top 5"
Enter
Sleep 3s
