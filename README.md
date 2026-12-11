# Barbearia Agenda

Sistema em português para uma barbearia com uma agenda compartilhada. Usa Node.js 24 ou superior e SQLite, sem dependências externas.

## Iniciar no PowerShell

```powershell
$env:ADMIN_PASSWORD = Read-Host "Senha da gestão (mínimo de 12 caracteres)"
node server.mjs
```

- Agendamento: http://127.0.0.1:3000/
- Gestão: http://127.0.0.1:3000/gestao

Para testar a gestão sem senha, pare o servidor e inicie com `$env:LOCAL_ADMIN_NO_PASSWORD = '1'` antes de executar `node server.mjs`. Use esse modo apenas no PC, sem túnel público. Para voltar a pedir senha, pare o servidor, execute `Remove-Item Env:LOCAL_ADMIN_NO_PASSWORD` e siga o comando de inicialização acima.

Abra a gestão para cadastrar o nome da barbearia, ajustar os dias e horários de funcionamento e alterar os serviços de exemplo. Os clientes podem reservar até 30 dias à frente. O sistema usa o horário de São Paulo.

Cancelar um agendamento libera o horário. Concluir registra o preço combinado como entrada no caixa na data da conclusão. Registre outras entradas e saídas na seção Caixa e quantidades recebidas ou usadas na seção Estoque. O filtro mensal vale para os agendamentos, o caixa e o histórico do estoque.

## Publicar em um servidor Node.js

Em uma hospedagem com Node.js 24 e armazenamento persistente, configure `HOST=0.0.0.0`, `ADMIN_PASSWORD` e `SECURE_COOKIE=1`. Se a hospedagem fornecer `PORT`, o servidor usará esse valor. Defina `DATA_DIR` para a pasta persistente do SQLite e configure HTTPS na hospedagem. Execute `npm start`. Compartilhe a URL pública da raiz com os clientes e use o caminho `/gestao` para a administração.

Os dados ficam em `data/barbearia.sqlite` por padrão. Faça cópias do banco com o processo parado ou por meio de uma ferramenta de backup do SQLite.
