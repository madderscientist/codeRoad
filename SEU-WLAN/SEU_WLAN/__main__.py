import argparse
from . import login, logout

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="SEU 校园网工具")
    commands = parser.add_subparsers(dest="command", required=True)
    sign_in = commands.add_parser("login", help="登录校园网")
    sign_out = commands.add_parser("logout", help="注销校园网，可能同时解绑本机 MAC")
    for command in (sign_in, sign_out):
        command.add_argument("-a", "--account", required=True, help="账号")
    sign_in.add_argument("-p", "--password", required=True, help="密码")

    args = parser.parse_args()
    result = login(args.account, args.password) if args.command == "login" else logout(args.account)
    print(result)
    raise SystemExit(0 if result["result"] == "1" else 1)
