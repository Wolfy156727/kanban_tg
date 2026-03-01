import paramiko
c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect('45.8.230.12', username='root', password='Itg5DkBz7z', timeout=15)
# Update .env file
new_env = """PORT=3001
DATABASE_URL="postgresql://tguser:tgpass@localhost:5432/tg_task?schema=public"
TELEGRAM_BOT_TOKEN="8415887546:AAHWnWlpILq6i4kdQ5Ni_Ph1_-DIootOdSE"
JWT_SECRET="your_jwt_secret"
MINI_APP_URL="https://45.8.230.12.nip.io/miniappkanban"
"""
sftp = c.open_sftp()
with sftp.open('/root/tg-task/backend/.env', 'w') as f:
    f.write(new_env)
sftp.close()
# Restart the app
c.exec_command('pm2 restart tg-task')
c.close()
print("Updated .env and restarted tg-task")
